"""Rank the barcodes people scanned that Trawl could not answer.

Run from your own terminal (needs DATABASE_URL in backend/.env):
    cd ~/trawl/backend && python3 top_misses.py            # top 50
    python3 top_misses.py --limit 200 --csv misses.csv     # also save a CSV

Barcodes that have since been added to trawl_products are left out, so the list shrinks
as you fill gaps. The log stores no IP addresses or other user data.
"""
import argparse
import csv
import os
import sys
from pathlib import Path

import psycopg2
from dotenv import load_dotenv

load_dotenv(Path(__file__).parent / ".env")

QUERY = """
    SELECT m.barcode, m.miss_count, m.reason, m.first_seen::date, m.last_seen::date
    FROM trawl_misses m
    WHERE NOT EXISTS (
        SELECT 1 FROM trawl_products p
        WHERE (p.barcode = m.barcode OR p.barcode = substr(m.barcode, 2))
          AND COALESCE(p.review_status, 'approved') <> 'rejected'
    )
    ORDER BY m.miss_count DESC, m.last_seen DESC
    LIMIT %s
"""


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--limit", type=int, default=50)
    ap.add_argument("--csv", help="also write the list to this CSV file")
    args = ap.parse_args()
    url = os.getenv("DATABASE_URL")
    if not url:
        sys.exit("DATABASE_URL is not set (check backend/.env)")
    conn = psycopg2.connect(url)
    cur = conn.cursor()
    cur.execute(QUERY, (args.limit,))
    rows = cur.fetchall()
    conn.close()
    if not rows:
        print("No unanswered barcodes logged yet.")
        return
    print(f"{'misses':>6}  {'barcode':<14} {'reason':<16} first seen  last seen")
    for code, n, reason, first, last in rows:
        print(f"{n:>6}  {code:<14} {reason or '':<16} {first}  {last}")
    if args.csv:
        with open(args.csv, "w", newline="") as f:
            w = csv.writer(f)
            w.writerow(["barcode", "miss_count", "reason", "first_seen", "last_seen"])
            w.writerows(rows)
        print(f"\nSaved {len(rows)} rows to {args.csv}")


if __name__ == "__main__":
    main()
