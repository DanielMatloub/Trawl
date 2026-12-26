from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, HTMLResponse, Response
import html as htmllib
from share_card import make_card, level_for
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
import secrets
from grading import build_result, FACT_FIELDS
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


def is_unlocked(request: Request) -> bool:
    """True when the request carries a valid unlock token from a completed $5 purchase."""
    token = request.headers.get("x-unlock-token", "")
    if not token or len(token) > 100:
        return False
    try:
        conn = get_db()
        cur = conn.cursor()
        cur.execute("SELECT 1 FROM trawl_unlocks WHERE token = %s", (token,))
        ok = cur.fetchone() is not None
        conn.close()
        return ok
    except Exception as e:
        print(f"unlock check error: {e}")
        return False


def remaining_for(request: Request, scan_count: int):
    """Free scans left today, or None when the caller has unlimited scans."""
    if is_dev(request) or is_unlocked(request):
        return None
    return FREE_LIMIT - scan_count - 1


MAX_IMAGE_B64 = 8_000_000  # ~6 MB photo

supabase_client = create_client(
    os.getenv("SUPABASE_URL"),
    os.getenv("SUPABASE_SERVICE_KEY")
)

ALLOWED_ORIGINS = [o.strip() for o in os.getenv(
    "ALLOWED_ORIGINS", "https://trawl-two.vercel.app,http://localhost:3000"
).split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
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
        cur.execute("ALTER TABLE trawl_rate_limits ADD COLUMN IF NOT EXISTS misses_today INT DEFAULT 0")
        cur.execute("ALTER TABLE trawl_rate_limits ADD COLUMN IF NOT EXISTS miss_day DATE")
        cur.execute("ALTER TABLE trawl_products ADD COLUMN IF NOT EXISTS verified_source TEXT")
        cur.execute("ALTER TABLE trawl_products ADD COLUMN IF NOT EXISTS last_checked TIMESTAMPTZ")
        cur.execute("ALTER TABLE trawl_products ADD COLUMN IF NOT EXISTS grade_note TEXT")
        cur.execute("ALTER TABLE trawl_products ADD COLUMN IF NOT EXISTS cert_check TEXT")
        # where a row came from ('usda', 'lookup', 'label_photo') and whether a person has checked it
        cur.execute("ALTER TABLE trawl_products ADD COLUMN IF NOT EXISTS source TEXT")
        cur.execute("ALTER TABLE trawl_products ADD COLUMN IF NOT EXISTS review_status TEXT DEFAULT 'approved'")
        cur.execute("""
            CREATE TABLE IF NOT EXISTS trawl_misses (
                barcode TEXT PRIMARY KEY,
                miss_count INTEGER NOT NULL DEFAULT 1,
                reason TEXT,
                first_seen TIMESTAMPTZ DEFAULT NOW(),
                last_seen TIMESTAMPTZ DEFAULT NOW()
            )
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS trawl_messages (
                id SERIAL PRIMARY KEY,
                topic TEXT,
                email TEXT,
                message TEXT NOT NULL,
                ip TEXT,
                created_at TIMESTAMPTZ DEFAULT NOW()
            )
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS trawl_unlocks (
                token TEXT PRIMARY KEY,
                session_id TEXT UNIQUE NOT NULL,
                email TEXT,
                created_at TIMESTAMPTZ DEFAULT NOW()
            )
        """)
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

MISS_LIMIT = 20          # unanswered lookups per IP per day (each one calls outside services)
MISS_TABLE_MAX = 50000   # stop adding brand-new rows to trawl_misses past this


def charge_miss(ip: str) -> bool:
    """Count an unanswered lookup against this IP. Returns False once the daily cap is hit."""
    try:
        conn = get_db()
        cur = conn.cursor()
        cur.execute("""
            INSERT INTO trawl_rate_limits (ip, scan_count, last_reset, misses_today, miss_day)
            VALUES (%s, 0, CURRENT_DATE, 1, CURRENT_DATE)
            ON CONFLICT (ip) DO UPDATE
            SET misses_today = CASE WHEN trawl_rate_limits.miss_day = CURRENT_DATE
                                    THEN COALESCE(trawl_rate_limits.misses_today, 0) + 1 ELSE 1 END,
                miss_day = CURRENT_DATE
            RETURNING misses_today
        """, (ip,))
        n = cur.fetchone()[0]
        conn.commit()
        conn.close()
        return n <= MISS_LIMIT
    except Exception as e:
        print(f"charge_miss error: {e}")
        return True


def barcode_check_ok(code: str) -> bool:
    """GTIN check digit (EAN-8, UPC-A, EAN-13, GTIN-14). UPC-E is expanded by the app before it gets here."""
    if not code.isdigit() or len(code) not in (8, 12, 13, 14):
        return False
    total = 0
    weight = 3
    for ch in reversed(code[:-1]):
        total += int(ch) * weight
        weight = 4 - weight
    return (10 - total % 10) % 10 == int(code[-1])

def barcode_variants(code: str) -> list:
    """12/13/14-digit forms of the same product (UPC-A is EAN-13 with a leading 0)."""
    if len(code) < 12 or not code.isdigit():
        return [code]
    core = code.lstrip("0")
    return list({code} | {core.zfill(n) for n in (12, 13, 14) if len(core) <= n})

def get_cached_product(barcode: str):
    variants = barcode_variants(barcode)
    conn = get_db()
    cur = conn.cursor()
    cur.execute("""
        SELECT product_name, brand, species, origin_country, fishing_method,
               sustainability_score, environmental_impact, certifications, confidence, last_updated,
               COALESCE(verified, FALSE), verified_source, grade_note, cert_check,
               COALESCE(review_status, 'approved')
        FROM trawl_products
        WHERE barcode = ANY(%s) AND COALESCE(review_status, 'approved') <> 'rejected'
        ORDER BY (barcode = %s) DESC LIMIT 1
    """, (variants, barcode))
    row = cur.fetchone()
    if row:
        cur.execute("UPDATE trawl_products SET scan_count = scan_count + 1 WHERE barcode = ANY(%s)", (variants,))
        conn.commit()
    conn.close()
    return row

def cache_product(barcode: str, data: dict, source: str = None, review_status: str = None):
    """Save a graded product. `source` and `review_status` are only written when given, so a
    later refresh never resets a label-photo row back to approved."""
    columns = ["barcode", "product_name", "brand", "species", "origin_country", "fishing_method",
               "sustainability_score", "environmental_impact", "certifications", "confidence", "grade_note"]
    values = [barcode, data.get("product_name"), data.get("brand"), data.get("species"),
              data.get("origin_country"), data.get("fishing_method"), data.get("sustainability_score"),
              data.get("environmental_impact"), data.get("certifications"), data.get("confidence"),
              data.get("grade_note")]
    if source:
        columns.append("source")
        values.append(source)
    if review_status:
        columns.append("review_status")
        values.append(review_status)
    updates = ", ".join(f"{c} = EXCLUDED.{c}" for c in columns[1:])
    sql = (f"INSERT INTO trawl_products ({', '.join(columns)}) VALUES ({', '.join(['%s'] * len(columns))}) "
           f"ON CONFLICT (barcode) DO UPDATE SET {updates}, last_updated = NOW()")
    conn = get_db()
    cur = conn.cursor()
    cur.execute(sql, values)
    conn.commit()
    conn.close()

def log_miss(barcode: str, reason: str):
    """Count a barcode people looked for that we could not answer. Stores no IP or user data."""
    code = barcode.zfill(13) if barcode.isdigit() and len(barcode) in (12, 13) else barcode
    try:
        conn = get_db()
        cur = conn.cursor()
        cur.execute("SELECT COUNT(*) FROM trawl_misses")
        if cur.fetchone()[0] >= MISS_TABLE_MAX:
            cur.execute("UPDATE trawl_misses SET miss_count = miss_count + 1, last_seen = NOW() WHERE barcode = %s", (code[:32],))
            conn.commit()
            conn.close()
            return
        cur.execute("""
            INSERT INTO trawl_misses (barcode, reason) VALUES (%s, %s)
            ON CONFLICT (barcode) DO UPDATE
            SET miss_count = trawl_misses.miss_count + 1, reason = EXCLUDED.reason, last_seen = NOW()
        """, (code[:32], reason))
        conn.commit()
        conn.close()
    except Exception as e:
        print(f"miss log error: {e}")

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
        max_tokens=800,
        messages=[{
            "role": "user",
            "content": f"""You are a seafood sustainability expert. Report FACTS about this product. Use 'unknown' where the data does not say; do not invent specifics. Do NOT assign a grade.

Product info:
- Name: {product_info.get('product_name', 'Unknown')}
- Brand: {product_info.get('brand', 'Unknown')}
- Origin: {product_info.get('origin_country', 'Unknown')}
- Description: {product_info.get('description', '')}
- Ingredients: {product_info.get('ingredients', '')}

Respond with ONLY a JSON object, no markdown:
{{
{FACT_FIELDS}
}}"""
        }]
    )
    facts = parse_json_text(message.content[0].text)
    if facts.get("is_seafood") is False:
        return {"error": "not_seafood", "message": "This doesn't look like a seafood product."}
    return build_result(facts)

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
        messages=[{
            "role": "user",
            "content": [
                {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": image_base64}},
                {"type": "text", "text": f"""You are a seafood sustainability expert. Read this seafood product label and report FACTS visible on it (species, origin, catch or farm method, certification logos). Use 'unknown' where the label does not say. Do NOT assign a grade.

Respond with ONLY a JSON object, no markdown:
{{
  "product_name": "product name from label",
  "brand": "brand name",
{FACT_FIELDS}
}}"""}
            ]
        }]
    )
    facts = parse_json_text(message.content[0].text)
    if facts.get("is_seafood") is False:
        return {"error": "not_seafood", "message": "This doesn't look like a seafood product."}
    return build_result(facts, {"product_name": facts.get("product_name"), "brand": facts.get("brand")})

@app.get("/health")
def health():
    """Uptime monitors hit this. Returns 503 if the database can't be reached."""
    try:
        conn = get_db()
        cur = conn.cursor()
        cur.execute("SELECT 1")
        conn.close()
    except Exception as e:
        print(f"health db error: {e}")
        return JSONResponse({"ok": False, "db": False}, status_code=503)
    return {"ok": True, "db": True}



def client_ip(request: Request) -> str:
    """Caller's IP. Uses the LAST x-forwarded-for entry (added by Railway's proxy);
    earlier entries are client-supplied and could be faked to dodge the free-scan limit."""
    xff = request.headers.get("x-forwarded-for", "")
    parts = [p.strip() for p in xff.split(",") if p.strip()]
    return parts[-1] if parts else (request.client.host if request.client else "unknown")


_last_alert = {}


@app.exception_handler(Exception)
async def alert_on_error(request: Request, exc: Exception):
    """Email the owner when a request crashes (at most one email per route every 15 minutes)."""
    import time, traceback
    route = f"{request.method} {request.url.path}"
    print(f"unhandled error on {route}: {exc!r}")
    now = time.time()
    if now - _last_alert.get(route, 0) > 900:
        _last_alert[route] = now
        try:
            notify_owner("Server error", "noreply@trawl.invalid", f"{route}\n\n{type(exc).__name__}: {str(exc)[:500]}\n\n{traceback.format_exc()[-1500:]}")
        except Exception as e:
            print(f"alert failed: {e}")
    return JSONResponse({"error": "server_error", "message": "Something went wrong."}, status_code=500)


PUBLIC_API_URL = os.getenv("PUBLIC_API_URL", "https://trawl-production-1443.up.railway.app")


def peek_product(barcode: str):
    """Read-only lookup for share cards. Never calls the AI and never bumps scan_count."""
    if not (barcode.isdigit() and 8 <= len(barcode) <= 14):
        return None
    try:
        conn = get_db()
        cur = conn.cursor()
        cur.execute(
            "SELECT product_name, brand, fishing_method, sustainability_score FROM trawl_products WHERE barcode = %s AND COALESCE(review_status, 'approved') <> 'rejected'",
            (barcode,),
        )
        row = cur.fetchone()
        conn.close()
        return row
    except Exception as e:
        print(f"peek error: {e}")
        return None


@app.get("/og/{barcode}.png")
def og_image(barcode: str):
    row = peek_product(barcode)
    if row and level_for(row[3]):
        png = make_card(row[0], row[1], row[3], row[2])
    else:
        png = make_card()
    return Response(png, media_type="image/png", headers={"Cache-Control": "public, max-age=86400"})


@app.get("/share/{barcode}", response_class=HTMLResponse)
def share_page(barcode: str):
    """What link-preview crawlers read. People who open it are sent straight to the product."""
    e = lambda v: htmllib.escape(str(v or ""), quote=True)
    row = peek_product(barcode)
    known = bool(row and level_for(row[3]))
    if known:
        label = level_for(row[3])[0]
        title = f"{row[0]}: {label.lower()} for the ocean"
        desc = (f"Caught by {row[2]}. " if row[2] else "") + "Rated by Trawl. An AI-assisted estimate, not an official rating."
        target = f"{SITE_URL}/?scan={barcode}"
        page_url = f"{SITE_URL}/p/{barcode}"
        image = f"{PUBLIC_API_URL}/og/{barcode}.png"
    else:
        title = "Trawl: see what your seafood costs the ocean"
        desc = "Scan a seafood barcode to learn how it was caught and what that means for marine life."
        target = SITE_URL
        page_url = SITE_URL
        image = f"{PUBLIC_API_URL}/og/0.png"
    body = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>{e(title)}</title>
<meta name="description" content="{e(desc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Trawl">
<meta property="og:title" content="{e(title)}">
<meta property="og:description" content="{e(desc)}">
<meta property="og:url" content="{e(page_url)}">
<meta property="og:image" content="{e(image)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{e(title)}">
<meta name="twitter:description" content="{e(desc)}">
<meta name="twitter:image" content="{e(image)}">
<meta http-equiv="refresh" content="0;url={e(target)}">
</head><body><p><a href="{e(target)}">Open in Trawl</a></p>
<script>location.replace({json.dumps(target)});</script></body></html>"""
    return HTMLResponse(body, headers={"Cache-Control": "public, max-age=300"})

@app.get("/scan/{barcode}")
def scan_barcode(barcode: str, request: Request):
    ip = client_ip(request)

    scan_count, last_reset, paid = get_ip_usage(ip)
    if last_reset < date.today():
        scan_count = 0
    if scan_count >= FREE_LIMIT and not paid and not is_dev(request) and not is_unlocked(request):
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
            "grade_note": cached[12],
            "cert_check": cached[13],
            "review_status": cached[14],
            "cached": True,
            "scans_remaining": remaining_for(request, scan_count)
        }

    if not barcode_check_ok(barcode):
        return {"error": "invalid_barcode", "message": "That barcode didn't read correctly. Try scanning it again."}

    if not is_dev(request) and not charge_miss(ip):
        return {"error": "too_many_lookups", "message": "Too many new-product lookups today. Please try again tomorrow, or add the label photo."}

    product_info = lookup_barcode(barcode)
    if not product_info.get("product_name"):
        log_miss(barcode, "not_found")
        return {"error": "not_found", "message": "Product not found. Try photographing the label instead."}

    try:
        analysis = analyze_with_claude(barcode, product_info)
    except Exception as e:
        print(f"analysis error for {barcode}: {e}")
        log_miss(barcode, "analysis_failed")
        return {"error": "analysis_failed", "message": "We couldn't analyze this product right now. Please try again."}
    if analysis.get("error"):
        return analysis
    merged = {**product_info, **analysis}
    cache_product(barcode, merged, source="lookup")
    increment_ip_usage(ip)

    return {
        **merged,
        "cached": False,
        "scans_remaining": remaining_for(request, scan_count)
    }

class LabelScanRequest(BaseModel):
    barcode: str
    image: str

@app.post("/scan-label")
def scan_label(req: LabelScanRequest, request: Request):
    ip = client_ip(request)
    if not barcode_check_ok(req.barcode):
        return {"error": "invalid_barcode", "message": "That barcode didn't read correctly. Scan it again, then add the label."}

    scan_count, last_reset, paid = get_ip_usage(ip)
    if last_reset < date.today():
        scan_count = 0
    if scan_count >= FREE_LIMIT and not paid and not is_dev(request) and not is_unlocked(request):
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
    if analysis.get("error"):
        return analysis
    image_url = upload_label_image(req.barcode, req.image)
    if image_url:
        analysis["label_image_url"] = image_url

    # Shown to the person right away, but marked pending until someone reviews the photo.
    cache_product(req.barcode, analysis, source="label_photo", review_status="pending")
    increment_ip_usage(ip)

    return {
        **analysis,
        "review_status": "pending",
        "cached": False,
        "scans_remaining": remaining_for(request, scan_count)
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
    ip = client_ip(request)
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

SITE_URL = os.getenv("SITE_URL", "https://trawl-two.vercel.app")


@app.post("/create-checkout-session")
def create_checkout_session(request: Request):
    session = stripe.checkout.Session.create(
        line_items=[{
            "price_data": {
                "currency": "usd",
                "product_data": {"name": "Trawl: Unlimited Scans"},
                "unit_amount": 500,
            },
            "quantity": 1,
        }],
        mode="payment",
        success_url=f"{SITE_URL}?payment=success&session_id={{CHECKOUT_SESSION_ID}}",
        cancel_url=f"{SITE_URL}?payment=cancelled",
    )
    return {"url": session.url}


def issue_unlock(session_id: str, email):
    """One unlock token per paid checkout session (safe to call twice)."""
    conn = get_db()
    cur = conn.cursor()
    cur.execute("SELECT token FROM trawl_unlocks WHERE session_id = %s", (session_id,))
    row = cur.fetchone()
    if row:
        conn.close()
        return row[0]
    token = secrets.token_urlsafe(32)
    cur.execute(
        "INSERT INTO trawl_unlocks (token, session_id, email) VALUES (%s, %s, %s) ON CONFLICT (session_id) DO NOTHING",
        (token, session_id, email),
    )
    conn.commit()
    cur.execute("SELECT token FROM trawl_unlocks WHERE session_id = %s", (session_id,))
    token = cur.fetchone()[0]
    conn.close()
    return token


class ClaimRequest(BaseModel):
    session_id: str


@app.post("/claim-session")
def claim_session(req: ClaimRequest):
    """Called by the app after Stripe sends the buyer back. Verifies payment with Stripe."""
    sid = req.session_id.strip()
    if not sid.startswith("cs_") or len(sid) > 200:
        return {"error": "invalid", "message": "That payment link isn't valid."}
    try:
        session = stripe.checkout.Session.retrieve(sid).to_dict()
    except Exception as e:
        print(f"claim retrieve error: {e}")
        return {"error": "invalid", "message": "We couldn't verify that payment."}
    if session.get("payment_status") != "paid":
        return {"error": "unpaid", "message": "That payment hasn't gone through."}
    email = (session.get("customer_details") or {}).get("email")
    return {"token": issue_unlock(sid, email)}


@app.post("/stripe-webhook")
async def stripe_webhook(request: Request):
    """Backup path: records the purchase even if the buyer closes the tab before returning."""
    secret = os.getenv("STRIPE_WEBHOOK_SECRET")
    if not secret:
        return {"error": "not_configured"}
    payload = await request.body()
    try:
        event = stripe.Webhook.construct_event(payload, request.headers.get("stripe-signature", ""), secret).to_dict()
    except Exception:
        return {"error": "bad_signature"}
    if event["type"] == "checkout.session.completed":
        s = event["data"]["object"]
        if s.get("payment_status") == "paid":
            issue_unlock(s["id"], (s.get("customer_details") or {}).get("email"))
    return {"ok": True}

def notify_owner(topic: str, email: str, msg: str):
    """Email the site owner about a new message. Best effort: the message is already saved."""
    key = os.getenv("RESEND_API_KEY")
    to = os.getenv("NOTIFY_EMAIL")
    if not key or not to:
        return
    try:
        requests.post(
            "https://api.resend.com/emails",
            headers={"Authorization": f"Bearer {key}"},
            json={
                "from": os.getenv("NOTIFY_FROM", "Trawl <onboarding@resend.dev>"),
                "to": [to],
                **({"reply_to": email} if "@" in email and not email.endswith(".invalid") else {}),
                "subject": f"[Trawl] {topic}",
                "text": f"Topic: {topic}\nFrom: {email}\n\n{msg}",
            },
            timeout=8,
        )
    except Exception as e:
        print(f"notify error: {e}")


CONTACT_TOPICS = {"General", "Database access", "Billing or refund", "Data removal", "Report a problem"}


class ContactRequest(BaseModel):
    topic: str = "General"
    email: str = ""
    message: str
    website: str = ""  # honeypot: real people leave this empty


@app.post("/contact")
def contact(req: ContactRequest, request: Request):
    if req.website.strip():
        return {"ok": True}  # bot: pretend it worked
    msg = req.message.strip()
    email = req.email.strip()
    if len(msg) < 10 or len(msg) > 2000:
        return {"error": "invalid", "message": "Please write a message between 10 and 2000 characters."}
    if "@" not in email or "." not in email.split("@")[-1] or len(email) > 200:
        return {"error": "invalid", "message": "Please enter an email address so we can reply."}
    topic = req.topic if req.topic in CONTACT_TOPICS else "General"
    ip = client_ip(request)
    conn = get_db()
    cur = conn.cursor()
    cur.execute("SELECT COUNT(*) FROM trawl_messages WHERE ip = %s AND created_at > NOW() - INTERVAL '1 day'", (ip,))
    if cur.fetchone()[0] >= 5:
        conn.close()
        return {"error": "too_many", "message": "You've sent a few messages today. Please try again tomorrow."}
    cur.execute("INSERT INTO trawl_messages (topic, email, message, ip) VALUES (%s, %s, %s, %s)", (topic, email, msg, ip))
    conn.commit()
    conn.close()
    notify_owner(topic, email, msg)
    return {"ok": True}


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
          AND COALESCE(review_status, 'approved') = 'approved'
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