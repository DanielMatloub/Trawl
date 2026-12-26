"""Review products that people added by photographing a label.

Run from your own terminal (needs DATABASE_URL in backend/.env):
    cd ~/trawl/backend && python3 review_labels.py                  # list pending rows
    python3 review_labels.py --approve 0123456789012 0987654321098  # keep them
    python3 review_labels.py --reject  0123456789012                # hide them

Pending rows are shown to everyone with a "not yet reviewed" tag. Rejected rows are hidden
and the barcode asks for a label photo again. Open each photo link and compare it with the
row before approving. If the bucket is made private later, the photo links need signed URLs.
"""
import argparse
import os
import sys
from pathlib import Path

import psycopg2
from dotenv import load_dotenv

load_dotenv(Path(__file__).parent / ".env")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--approve", nargs="+", metavar="BARCODE")
    ap.add_argument("--reject", nargs="+", metavar="BARCODE")
    args = ap.parse_args()
    url = os.getenv("DATABASE_URL")
    if not url:
        sys.exit("DATABASE_URL is not set (check backend/.env)")
    conn = psycopg2.connect(url)
    cur = conn.cursor()

    for codes, status in ((args.approve, "approved"), (args.reject, "rejected")):
        if not codes:
            continue
        cur.execute(
            "UPDATE trawl_products SET review_status = %s "
            "WHERE barcode = ANY(%s) AND review_status = 'pending' RETURNING barcode",
            (status, codes),
        )
        done = {r[0] for r in cur.fetchall()}
        conn.commit()
        print(f"{status}: {', '.join(sorted(done)) or 'none'}")
        missing = [c for c in codes if c not in done]
        if missing:
            print(f"  not pending (check the digits): {', '.join(missing)}")
        return

    cur.execute("""
        SELECT barcode, product_name, brand, species, fishing_method, origin_country,
               sustainability_score, last_updated::date
        FROM trawl_products WHERE review_status = 'pending' ORDER BY last_updated
    """)
    rows = cur.fetchall()
    conn.close()
    if not rows:
        print("Nothing waiting for review.")
        return
    base = (os.getenv("SUPABASE_URL") or "").rstrip("/")
    print(f"{len(rows)} waiting for review:\n")
    for code, name, brand, species, method, origin, score, day in rows:
        print(f"{code}  ({day})")
        print(f"  name: {name or '-'} | brand: {brand or '-'}")
        print(f"  species: {species or '-'} | method: {method or '-'} | origin: {origin or '-'} | score: {score}")
        if base:
            print(f"  photo: {base}/storage/v1/object/public/trawl-labels/{code}.jpg")
        print()


if __name__ == "__main__":
    main()
