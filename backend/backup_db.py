"""Back up every trawl_* table to compressed CSV files outside the repo.

Run from your own terminal (needs DATABASE_URL in backend/.env):
    cd ~/trawl/backend && python3 backup_db.py

Output: ~/trawl-backups/YYYY-MM-DD/<table>.csv.gz (+ manifest.json).
Keeps the newest 8 backups and deletes older ones. Backups hold emails and unlock
tokens, so keep that folder private and never put it in git.
"""
import gzip
import json
import os
import shutil
import sys
from datetime import date, datetime
from pathlib import Path

import psycopg2
from dotenv import load_dotenv

load_dotenv(Path(__file__).parent / ".env")

KEEP = 8
OUT_ROOT = Path(os.getenv("TRAWL_BACKUP_DIR", str(Path.home() / "trawl-backups")))


def main():
    url = os.getenv("DATABASE_URL")
    if not url:
        sys.exit("DATABASE_URL is not set (check backend/.env)")
    conn = psycopg2.connect(url)
    cur = conn.cursor()
    cur.execute(
        "SELECT table_name FROM information_schema.tables "
        "WHERE table_schema = 'public' AND table_name LIKE 'trawl\\_%' ORDER BY 1"
    )
    tables = [r[0] for r in cur.fetchall()]
    if not tables:
        sys.exit("No trawl_ tables found. Wrong database?")

    out = OUT_ROOT / date.today().isoformat()
    out.mkdir(parents=True, exist_ok=True)
    manifest = {"created": datetime.now().isoformat(timespec="seconds"), "tables": {}}

    for t in tables:
        path = out / f"{t}.csv.gz"
        with gzip.open(path, "wt", encoding="utf-8", newline="") as f:
            cur.copy_expert(f'COPY "{t}" TO STDOUT WITH (FORMAT csv, HEADER true)', f)
        cur.execute(f'SELECT count(*) FROM "{t}"')
        rows = cur.fetchone()[0]
        cur.execute(
            "SELECT column_name, data_type FROM information_schema.columns "
            "WHERE table_schema='public' AND table_name=%s ORDER BY ordinal_position", (t,)
        )
        manifest["tables"][t] = {"rows": rows, "columns": cur.fetchall(), "file": path.name}
        print(f"{t}: {rows:,} rows, {path.stat().st_size / 1e6:.1f} MB")
    conn.close()

    (out / "manifest.json").write_text(json.dumps(manifest, indent=2))

    old = sorted(d for d in OUT_ROOT.iterdir() if d.is_dir() and d.name[:4].isdigit())
    for d in old[:-KEEP]:
        shutil.rmtree(d)
        print(f"removed old backup {d.name}")
    print(f"\nBackup saved to {out}")


if __name__ == "__main__":
    main()
