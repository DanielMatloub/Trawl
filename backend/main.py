from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import anthropic
import psycopg2
import stripe
import requests
import base64
from supabase import create_client
from dotenv import load_dotenv
import os
import json
import hmac
from datetime import date

load_dotenv()

app = FastAPI()
stripe.api_key = os.getenv("STRIPE_SECRET_KEY")
FREE_LIMIT = 10
MODEL = "claude-sonnet-4-6"
DEV_KEY = os.getenv("DEV_KEY", "")


def is_dev(request: Request) -> bool:
    """True when the request carries the secret developer key (skips scan limits)."""
    sent = request.headers.get("x-dev-key", "")
    return bool(DEV_KEY) and hmac.compare_digest(sent, DEV_KEY)


MAX_IMAGE_B64 = 8_000_000  # ~6 MB photo

supabase_client = create_client(
    os.getenv("SUPABASE_URL"),
    os.getenv("SUPABASE_SERVICE_KEY")
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

def get_db():
    db_url = os.getenv("DATABASE_URL")
    if db_url:
        return psycopg2.connect(db_url)
    return psycopg2.connect(host="localhost", dbname="trawl", user="postgres", password="pass")

def ensure_schema():
    """Idempotent: adds the columns/tables the trust features need."""
    try:
        conn = get_db()
        cur = conn.cursor()
        cur.execute("ALTER TABLE trawl_products ADD COLUMN IF NOT EXISTS verified BOOLEAN DEFAULT FALSE")
        cur.execute("ALTER TABLE trawl_products ADD COLUMN IF NOT EXISTS verified_source TEXT")
        cur.execute("ALTER TABLE trawl_products ADD COLUMN IF NOT EXISTS last_checked TIMESTAMPTZ")
        cur.execute("""
            CREATE TABLE IF NOT EXISTS trawl_reports (
                id SERIAL PRIMARY KEY,
                barcode TEXT NOT NULL,
                reason TEXT NOT NULL,
                note TEXT,
                ip TEXT,
                created_at TIMESTAMPTZ DEFAULT NOW()
            )
        """)
        conn.commit()
        conn.close()
    except Exception as e:
        print(f"ensure_schema error: {e}")

@app.on_event("startup")
def on_startup():
    ensure_schema()

def get_ip_usage(ip: str):
    conn = get_db()
    cur = conn.cursor()
    cur.execute("SELECT scan_count, last_reset, paid FROM trawl_rate_limits WHERE ip = %s", (ip,))
    row = cur.fetchone()
    conn.close()
    return row if row else (0, date.today(), False)

def increment_ip_usage(ip: str):
    conn = get_db()
    cur = conn.cursor()
    cur.execute("""
        INSERT INTO trawl_rate_limits (ip, scan_count, last_reset)
        VALUES (%s, 1, CURRENT_DATE)
        ON CONFLICT (ip) DO UPDATE
        SET scan_count = CASE
            WHEN trawl_rate_limits.last_reset < CURRENT_DATE THEN 1
            ELSE trawl_rate_limits.scan_count + 1
        END,
        last_reset = CURRENT_DATE
    """, (ip,))
    conn.commit()
    conn.close()

def get_cached_product(barcode: str):
    conn = get_db()
    cur = conn.cursor()
    cur.execute("""
        SELECT product_name, brand, species, origin_country, fishing_method,
               sustainability_score, environmental_impact, certifications, confidence, last_updated,
               COALESCE(verified, FALSE), verified_source
        FROM trawl_products WHERE barcode = %s
    """, (barcode,))
    row = cur.fetchone()
    if row:
        cur.execute("UPDATE trawl_products SET scan_count = scan_count + 1 WHERE barcode = %s", (barcode,))
        conn.commit()
    conn.close()
    return row

def cache_product(barcode: str, data: dict):
    conn = get_db()
    cur = conn.cursor()
    cur.execute("""
        INSERT INTO trawl_products (barcode, product_name, brand, species, origin_country,
            fishing_method, sustainability_score, environmental_impact, certifications, confidence)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        ON CONFLICT (barcode) DO UPDATE SET
            product_name = EXCLUDED.product_name,
            brand = EXCLUDED.brand,
            species = EXCLUDED.species,
            origin_country = EXCLUDED.origin_country,
            fishing_method = EXCLUDED.fishing_method,
            sustainability_score = EXCLUDED.sustainability_score,
            environmental_impact = EXCLUDED.environmental_impact,
            certifications = EXCLUDED.certifications,
            confidence = EXCLUDED.confidence,
            last_updated = NOW()
    """, (barcode, data.get("product_name"), data.get("brand"), data.get("species"),
          data.get("origin_country"), data.get("fishing_method"), data.get("sustainability_score"),
          data.get("environmental_impact"), data.get("certifications"), data.get("confidence")))
    conn.commit()
    conn.close()

def lookup_barcode(barcode: str) -> dict:
    product_info = {}

    try:
        res = requests.get(f"https://api.upcitemdb.com/prod/trial/lookup?upc={barcode}", timeout=5)
        data = res.json()
        if data.get("items"):
            item = data["items"][0]
            product_info["product_name"] = item.get("title", "")
            product_info["brand"] = item.get("brand", "")
            product_info["description"] = item.get("description", "")
    except Exception as e:
        print(f"UPC Item DB error: {e}")

    try:
        res = requests.get(f"https://world.openfoodfacts.org/api/v0/product/{barcode}.json", timeout=5)
        data = res.json()
        if data.get("status") == 1:
            p = data["product"]
            if not product_info.get("product_name"):
                product_info["product_name"] = p.get("product_name", "")
            if not product_info.get("brand"):
                product_info["brand"] = p.get("brands", "")
            product_info["origin_country"] = p.get("countries", "")
            product_info["ingredients"] = p.get("ingredients_text", "")
    except Exception as e:
        print(f"Open Food Facts error: {e}")

    return product_info

def parse_json_text(text: str) -> dict:
    """Parse a model reply that may be wrapped in a markdown code fence."""
    text = text.strip()
    if text.startswith("```"):
        text = text.split("```")[1]
        if text.startswith("json"):
            text = text[4:]
    return json.loads(text.strip())

def analyze_with_claude(barcode: str, product_info: dict) -> dict:
    client = anthropic.Anthropic(api_key=os.getenv("ANTHROPIC_API_KEY"))
    message = client.messages.create(
        model=MODEL,
        max_tokens=1024,
        messages=[
            {
                "role": "user",
                "content": f"""You are a seafood sustainability expert. Analyze this seafood product and provide an environmental impact assessment.

Product info:
- Name: {product_info.get('product_name', 'Unknown')}
- Brand: {product_info.get('brand', 'Unknown')}
- Origin: {product_info.get('origin_country', 'Unknown')}
- Description: {product_info.get('description', '')}
- Ingredients: {product_info.get('ingredients', '')}

Respond with ONLY a JSON object, no markdown:
{{
  "species": "common name of the fish species",
  "origin_country": "country or region of origin",
  "fishing_method": "most likely fishing method (e.g. purse seine, longline, trawl, pole and line)",
  "sustainability_score": "A, B, C, D, or F",
  "environmental_impact": "3-4 sentence plain English assessment of the environmental impact",
  "certifications": "any known certifications for this brand/product (MSC, ASC, Friend of the Sea, etc.) or 'None known'",
  "confidence": "high, medium, or low - how confident you are in this assessment"
}}"""
            }
        ]
    )
    return parse_json_text(message.content[0].text)

def upload_label_image(barcode: str, image_base64: str) -> str:
    try:
        image_data = base64.b64decode(image_base64)
        path = f"{barcode}.jpg"
        supabase_client.storage.from_("trawl-labels").upload(
            path, image_data, {"content-type": "image/jpeg", "upsert": "true"}
        )
        return f"{os.getenv('SUPABASE_URL')}/storage/v1/object/public/trawl-labels/{path}"
    except Exception as e:
        print(f"Image upload error: {e}")
        return None

def analyze_label_with_claude(image_base64: str) -> dict:
    client = anthropic.Anthropic(api_key=os.getenv("ANTHROPIC_API_KEY"))
    message = client.messages.create(
        model=MODEL,
        max_tokens=1024,
        messages=[
            {
                "role": "user",
                "content": [
                    {
                        "type": "image",
                        "source": {
                            "type": "base64",
                            "media_type": "image/jpeg",
                            "data": image_base64
                        }
                    },
                    {
                        "type": "text",
                        "text": """You are a seafood sustainability expert. Read this seafood product label and provide an environmental impact assessment.

Extract all information visible on the label (product name, brand, species, origin, fishing method, certifications) and assess the environmental impact.

Respond with ONLY a JSON object, no markdown:
{
  "product_name": "product name from label",
  "brand": "brand name",
  "species": "fish species",
  "origin_country": "country or region of origin",
  "fishing_method": "fishing method if shown, otherwise infer from species/origin",
  "sustainability_score": "A, B, C, D, or F",
  "environmental_impact": "3-4 sentence plain English assessment",
  "certifications": "any certifications visible on label or known for this brand",
  "confidence": "high, medium, or low"
}"""
                    }
                ]
            }
        ]
    )
    return parse_json_text(message.content[0].text)

@app.get("/health")
def health():
    return {"ok": True}

@app.get("/scan/{barcode}")
def scan_barcode(barcode: str, request: Request):
    ip = request.headers.get("x-forwarded-for", request.client.host)

    scan_count, last_reset, paid = get_ip_usage(ip)
    if last_reset < date.today():
        scan_count = 0
    if scan_count >= FREE_LIMIT and not paid and not is_dev(request):
        return {
            "error": "limit_reached",
            "message": f"You've used all {FREE_LIMIT} free scans today. Unlock unlimited for $5."
        }

    cached = get_cached_product(barcode)
    if cached:
        increment_ip_usage(ip)
        return {
            "product_name": cached[0],
            "brand": cached[1],
            "species": cached[2],
            "origin_country": cached[3],
            "fishing_method": cached[4],
            "sustainability_score": cached[5],
            "environmental_impact": cached[6],
            "certifications": cached[7],
            "confidence": cached[8],
            "last_updated": str(cached[9]),
            "verified": bool(cached[10]),
            "verified_source": cached[11],
            "cached": True,
            "scans_remaining": FREE_LIMIT - scan_count - 1
        }

    product_info = lookup_barcode(barcode)
    if not product_info.get("product_name"):
        return {"error": "not_found", "message": "Product not found. Try photographing the label instead."}

    try:
        analysis = analyze_with_claude(barcode, product_info)
    except Exception as e:
        print(f"analysis error for {barcode}: {e}")
        return {"error": "analysis_failed", "message": "We couldn't analyze this product right now. Please try again."}
    merged = {**product_info, **analysis}
    cache_product(barcode, merged)
    increment_ip_usage(ip)

    return {
        **merged,
        "cached": False,
        "scans_remaining": FREE_LIMIT - scan_count - 1
    }

class LabelScanRequest(BaseModel):
    barcode: str
    image: str

@app.post("/scan-label")
def scan_label(req: LabelScanRequest, request: Request):
    ip = request.headers.get("x-forwarded-for", request.client.host)

    scan_count, last_reset, paid = get_ip_usage(ip)
    if last_reset < date.today():
        scan_count = 0
    if scan_count >= FREE_LIMIT and not paid and not is_dev(request):
        return {
            "error": "limit_reached",
            "message": f"You've used all {FREE_LIMIT} free scans today. Unlock unlimited for $5."
        }

    if len(req.image) > MAX_IMAGE_B64:
        return {"error": "too_large", "message": "That photo is too large. Try again with a smaller one."}
    if get_cached_product(req.barcode):
        return {"error": "already_exists", "message": "This product is already in our database. Scan its barcode again."}

    try:
        analysis = analyze_label_with_claude(req.image)
    except Exception as e:
        print(f"label analysis error for {req.barcode}: {e}")
        return {"error": "analysis_failed", "message": "We couldn't read that label. Try a clearer photo."}
    image_url = upload_label_image(req.barcode, req.image)
    if image_url:
        analysis["label_image_url"] = image_url

    cache_product(req.barcode, analysis)
    increment_ip_usage(ip)

    return {
        **analysis,
        "cached": False,
        "scans_remaining": FREE_LIMIT - scan_count - 1
    }

REPORT_REASONS = {"wrong_species", "wrong_method_origin", "rating_off", "not_seafood", "other"}

class ReportRequest(BaseModel):
    barcode: str
    reason: str
    note: str = ""

@app.post("/report")
def report_problem(req: ReportRequest, request: Request):
    if req.reason not in REPORT_REASONS or not req.barcode.strip():
        return {"error": "invalid", "message": "Invalid report."}
    ip = request.headers.get("x-forwarded-for", request.client.host)
    conn = get_db()
    cur = conn.cursor()
    cur.execute("SELECT COUNT(*) FROM trawl_reports WHERE ip = %s AND created_at > NOW() - INTERVAL '1 day'", (ip,))
    if cur.fetchone()[0] >= 20:
        conn.close()
        return {"error": "too_many", "message": "Too many reports today. Thanks for your help."}
    cur.execute(
        "INSERT INTO trawl_reports (barcode, reason, note, ip) VALUES (%s, %s, %s, %s)",
        (req.barcode.strip()[:32], req.reason, (req.note or "")[:500], ip),
    )
    conn.commit()
    conn.close()
    return {"ok": True}

@app.post("/create-checkout-session")
def create_checkout_session(request: Request):
    session = stripe.checkout.Session.create(
        payment_method_types=["card"],
        line_items=[{
            "price_data": {
                "currency": "usd",
                "product_data": {"name": "Trawl — Unlimited Scans"},
                "unit_amount": 500,
            },
            "quantity": 1,
        }],
        mode="payment",
        success_url="https://trawl-two.vercel.app?payment=success",
        cancel_url="https://trawl-two.vercel.app?payment=cancelled",
    )
    return {"url": session.url}

@app.post("/agent/check-staleness")
def check_staleness(request: Request):
    # Simple auth check
    expected_key = os.getenv("AGENT_KEY")
    agent_key = request.headers.get("X-Agent-Key") or ""
    if not expected_key or not hmac.compare_digest(agent_key, expected_key):
        return {"error": "unauthorized"}

    conn = get_db()
    cur = conn.cursor()
    cur.execute("""
        SELECT barcode, species, fishing_method, origin_country, last_updated
        FROM trawl_products
        WHERE COALESCE(last_checked, last_updated) < NOW() - INTERVAL '90 days'
          AND NOT COALESCE(verified, FALSE)
        ORDER BY COALESCE(last_checked, last_updated) ASC
        LIMIT 20
    """)
    rows = cur.fetchall()
    conn.close()

    if not rows:
        return {"message": "No stale products found", "checked": 0, "refreshed": 0}

    client = anthropic.Anthropic(api_key=os.getenv("ANTHROPIC_API_KEY"))
    refreshed = 0

    for row in rows:
        barcode, species, fishing_method, origin_country, last_updated = row

        # Ask Claude if data is likely stale
        try:
            check = client.messages.create(
                model=MODEL,
                max_tokens=100,
                messages=[{
                    "role": "user",
                    "content": f"""Has the sustainability status of {species} caught by {fishing_method} from {origin_country} likely changed since {last_updated.strftime('%B %Y')}? Consider population assessments, fishing quota changes, or new certifications.

Respond with ONLY: {{"stale": true or false, "reason": "one sentence"}}"""
                }]
            )
            check_result = parse_json_text(check.content[0].text)
        except Exception as e:
            print(f"staleness check error for {barcode}: {e}")
            continue

        # Log the result and mark the row as checked, so the same rows aren't re-picked every month
        conn = get_db()
        cur = conn.cursor()
        cur.execute("""
            INSERT INTO trawl_staleness_log (barcode, stale, reason)
            VALUES (%s, %s, %s)
        """, (barcode, check_result.get("stale"), check_result.get("reason")))
        cur.execute("UPDATE trawl_products SET last_checked = NOW() WHERE barcode = %s", (barcode,))
        conn.commit()
        conn.close()

        # If stale, refresh the full analysis
        if check_result.get("stale"):
            product_info = lookup_barcode(barcode)
            if product_info.get("product_name"):
                try:
                    analysis = analyze_with_claude(barcode, product_info)
                    cache_product(barcode, {**product_info, **analysis})
                    refreshed += 1
                except Exception as e:
                    print(f"refresh error for {barcode}: {e}")

    return {
        "message": "Staleness check complete",
        "checked": len(rows),
        "refreshed": refreshed
    }