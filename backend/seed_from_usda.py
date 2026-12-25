"""Seed trawl_products from the USDA FoodData Central Branded Foods CSVs.

Uses Claude's Message Batches API (about half the normal price).

  python seed_from_usda.py prepare --data-dir ../usda/FoodData_Central_branded_food_csv_2026-10-29 [--limit 20]
      Dry run: filters to seafood, dedupes by UPC, skips UPCs already in the DB,
      and prints a sample plus a rough cost estimate. No API calls.

  python seed_from_usda.py submit  --data-dir ... [--limit N]
      Submits the batch and saves its id to batch_id.txt.

  python seed_from_usda.py status [--watch]
      Shows how far along the batch is (counts + progress bar).

  python seed_from_usda.py collect [--dry-run] [--overwrite]
      Checks the batch; when finished, writes results into trawl_products.
      Existing rows are never overwritten (ON CONFLICT DO NOTHING).

Needs ANTHROPIC_API_KEY and DATABASE_URL (backend/.env).
"""
import argparse, csv, json, os, sys, time
from grading import build_result, FACT_FIELDS

csv.field_size_limit(10**9)
MODEL = "claude-sonnet-4-6"
BATCH_FILE = "batch_id.txt"
SEAFOOD_WORDS = ("fish", "seafood")


def load_candidates(data_dir):
    """Latest branded_food row per UPC for seafood categories, plus product names."""
    best = {}
    with open(os.path.join(data_dir, "branded_food.csv"), newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            cat = (row.get("branded_food_category") or "").lower()
            upc = (row.get("gtin_upc") or "").strip()
            if not upc or not upc.isdigit() or not any(w in cat for w in SEAFOOD_WORDS):
                continue
            stamp = row.get("modified_date") or row.get("available_date") or ""
            if upc not in best or stamp > best[upc]["_stamp"]:
                row["_stamp"] = stamp
                best[upc] = row
    ids = {r["fdc_id"] for r in best.values()}
    names = {}
    with open(os.path.join(data_dir, "food.csv"), newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            if row["fdc_id"] in ids:
                names[row["fdc_id"]] = row.get("description", "")
    out = []
    for upc, r in best.items():
        out.append({
            "upc": upc,
            "name": names.get(r["fdc_id"], ""),
            "brand": (r.get("brand_name") or r.get("brand_owner") or "").strip(),
            "owner": (r.get("brand_owner") or "").strip(),
            "category": r.get("branded_food_category", ""),
            "ingredients": (r.get("ingredients") or "")[:1500],
        })
    return out


def verified_barcodes():
    import psycopg2
    conn = psycopg2.connect(os.getenv("DATABASE_URL"))
    cur = conn.cursor()
    cur.execute("SELECT barcode FROM trawl_products WHERE COALESCE(verified, FALSE)")
    have = {r[0] for r in cur.fetchall()}
    conn.close()
    return have


def existing_barcodes():
    import psycopg2
    conn = psycopg2.connect(os.getenv("DATABASE_URL"))
    cur = conn.cursor()
    cur.execute("SELECT barcode FROM trawl_products")
    have = {r[0] for r in cur.fetchall()}
    conn.close()
    return have


def variants(upc):
    """Scanners may report UPC-A (12) or EAN-13 (leading 0); store both forms."""
    core = upc.lstrip("0")
    forms = {upc}
    if len(core) <= 12:
        forms.add(core.zfill(12))
        forms.add(core.zfill(13))
    return forms


def prompt_for(p):
    return f"""You are a seafood sustainability expert. Report FACTS about this grocery product from the USDA branded foods database. You only have the name, brand and ingredients, so do not invent specifics the data cannot support; use 'unknown' when the data does not say. Do NOT assign a grade.

- Name: {p['name']}
- Brand: {p['brand']} (owner: {p['owner']})
- Category: {p['category']}
- Ingredients: {p['ingredients']}

Respond with ONLY a JSON object, no markdown:
{{
{FACT_FIELDS}
}}"""


def cmd_prepare(args, submit=False):
    cands = load_candidates(args.data_dir)
    try:
        have = verified_barcodes() if args.rerate else existing_barcodes()
    except Exception as e:
        print(f"(could not read DB, not skipping existing rows: {e})")
        have = set()
    todo = [c for c in cands if not (variants(c["upc"]) & have)]
    if args.limit:
        todo = todo[: args.limit]
    est_in = sum(len(prompt_for(c)) for c in todo) / 4
    est_out = 300 * len(todo)
    cost = (est_in * 3 + est_out * 15) / 1e6 * 0.5  # Sonnet list price x 50% batch discount
    print(f"{len(cands):,} seafood UPCs in USDA, {len(todo):,} not yet in the DB" + (" (re-rate mode: all except verified)" if args.rerate else ""))
    print(f"Rough batch cost: ~${cost:,.2f} (estimate; check current pricing)")
    for c in todo[:3]:
        print(" sample:", c["upc"], "|", c["name"], "|", c["brand"])
    if not submit:
        return
    if cost > args.max_cost:
        print(f"ABORTED: estimate ${cost:,.2f} exceeds --max-cost ${args.max_cost:,.2f}. "
              "Raise --max-cost or use --limit.")
        sys.exit(1)
    import anthropic
    client = anthropic.Anthropic(api_key=os.getenv("ANTHROPIC_API_KEY"))
    reqs = [{
        "custom_id": c["upc"],
        "params": {"model": MODEL, "max_tokens": 700,
                   "messages": [{"role": "user", "content": prompt_for(c)}]},
    } for c in todo]
    batch = client.messages.batches.create(requests=reqs)
    with open(BATCH_FILE, "w") as f:
        f.write(batch.id)
    meta = {c["upc"]: {"name": c["name"], "brand": c["brand"]} for c in todo}
    with open("batch_meta.json", "w") as f:
        json.dump(meta, f)
    print(f"Submitted batch {batch.id} ({len(reqs):,} requests). Run `collect` later.")


def parse_json(text):
    text = text.strip()
    if text.startswith("```"):
        text = text.split("```")[1]
        if text.startswith("json"):
            text = text[4:]
    return json.loads(text.strip())


def cmd_status(args):
    import anthropic
    client = anthropic.Anthropic(api_key=os.getenv("ANTHROPIC_API_KEY"))
    batch_id = open(BATCH_FILE).read().strip()
    while True:
        b = client.messages.batches.retrieve(batch_id)
        c = b.request_counts
        done = c.succeeded + c.errored + c.canceled + c.expired
        total = done + c.processing
        pct = 100 * done / total if total else 0
        bar = "#" * int(pct / 5) + "-" * (20 - int(pct / 5))
        print(f"[{bar}] {pct:5.1f}%  {done:,}/{total:,} done | ok {c.succeeded:,} "
              f"errored {c.errored:,} canceled {c.canceled:,} expired {c.expired:,} | {b.processing_status}")
        if b.processing_status == "ended":
            print("Finished. Run: python3 seed_from_usda.py collect --dry-run")
            return
        if not args.watch:
            print(f"Started {b.created_at:%Y-%m-%d %H:%M} UTC; expires {b.expires_at:%Y-%m-%d %H:%M} UTC")
            return
        time.sleep(30)


def cmd_collect(args):
    import anthropic, psycopg2
    from psycopg2.extras import execute_values
    client = anthropic.Anthropic(api_key=os.getenv("ANTHROPIC_API_KEY"))
    batch_id = open(BATCH_FILE).read().strip()
    meta = json.load(open("batch_meta.json"))
    batch = client.messages.batches.retrieve(batch_id)
    if batch.processing_status != "ended":
        print(f"Batch {batch_id} still {batch.processing_status}: {batch.request_counts}")
        return
    # 1) read every result first, so no DB connection sits idle while streaming
    rows = []
    skipped = failed = 0
    for res in client.messages.batches.results(batch_id):
        upc = res.custom_id
        if res.result.type != "succeeded":
            failed += 1
            continue
        try:
            d = parse_json(res.result.message.content[0].text)
        except Exception:
            failed += 1
            continue
        if not d.get("is_seafood", True):
            skipped += 1
            continue
        m = meta.get(upc, {})
        r = build_result(d)
        for code in variants(upc):
            rows.append((code, m.get("name"), m.get("brand"), r["species"],
                         r["origin_country"], r["fishing_method"],
                         r["sustainability_score"], r["environmental_impact"],
                         r["certifications"], r["confidence"], r["grade_note"]))
    seen = {}
    for r in rows:
        seen.setdefault(r[0], r)  # one row per barcode (12/13-digit forms can collide)
    rows = list(seen.values())
    print(f"parsed {len(rows):,} rows; non-seafood skipped {skipped:,}, failed {failed:,}")
    if args.dry_run:
        print("(dry run, nothing written)")
        return
    # 2) write in small chunks, each on a fresh connection, committing as we go
    CONFLICT = ("""ON CONFLICT (barcode) DO UPDATE SET species=EXCLUDED.species,
                   origin_country=EXCLUDED.origin_country, fishing_method=EXCLUDED.fishing_method,
                   sustainability_score=EXCLUDED.sustainability_score,
                   environmental_impact=EXCLUDED.environmental_impact,
                   certifications=EXCLUDED.certifications, confidence=EXCLUDED.confidence,
                   grade_note=EXCLUDED.grade_note, last_updated=NOW()
                   WHERE trawl_products.verified IS NOT TRUE"""
                if args.overwrite else "ON CONFLICT (barcode) DO NOTHING")
    conn0 = psycopg2.connect(os.getenv("DATABASE_URL"), connect_timeout=15)
    c0 = conn0.cursor()
    c0.execute("ALTER TABLE trawl_products ADD COLUMN IF NOT EXISTS grade_note TEXT")
    conn0.commit(); conn0.close()
    sql = """INSERT INTO trawl_products (barcode, product_name, brand, species, origin_country,
                 fishing_method, sustainability_score, environmental_impact, certifications, confidence, grade_note)
             VALUES %s """ + CONFLICT
    CHUNK = 300
    for i in range(0, len(rows), CHUNK):
        chunk = rows[i:i + CHUNK]
        for attempt in range(3):
            try:
                conn = psycopg2.connect(os.getenv("DATABASE_URL"), connect_timeout=15)
                cur = conn.cursor()
                execute_values(cur, sql, chunk)
                conn.commit()
                conn.close()
                break
            except psycopg2.OperationalError as e:
                print(f"  chunk {i}: retry {attempt + 1} ({str(e).splitlines()[0]})")
                time.sleep(2)
        else:
            print(f"Stopped at row {i:,}. Safe to re-run collect: finished chunks are kept.")
            return
        print(f"  wrote {min(i + CHUNK, len(rows)):,}/{len(rows):,}")
    print("done")


if __name__ == "__main__":
    try:
        from dotenv import load_dotenv
        load_dotenv()
    except ImportError:
        pass
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("prepare", "submit"):
        p = sub.add_parser(name)
        p.add_argument("--data-dir", required=True)
        p.add_argument("--limit", type=int)
        p.add_argument("--rerate", action="store_true",
                       help="include products already in the DB (skips verified ones); collect with --overwrite")
        p.add_argument("--max-cost", type=float, default=30.0,
                       help="refuse to submit if the estimated cost is higher (USD)")
    st = sub.add_parser("status")
    st.add_argument("--watch", action="store_true", help="refresh every 30s until finished")
    c = sub.add_parser("collect")
    c.add_argument("--dry-run", action="store_true")
    c.add_argument("--overwrite", action="store_true", help="re-rate existing products (never touches verified ones)")
    a = ap.parse_args()
    if a.cmd == "prepare":
        cmd_prepare(a)
    elif a.cmd == "submit":
        cmd_prepare(a, submit=True)
    elif a.cmd == "status":
        cmd_status(a)
    else:
        cmd_collect(a)
