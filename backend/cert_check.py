"""Check products' MSC / ASC claims against the public MSC fishery and ASC farm lists.

A claim is a certification named in the product's data (not inferred). The check looks
for a certified fishery (MSC) or farm (ASC) for the same species, and where possible a
matching gear type or country. It supports a claim; it does NOT prove that this
specific package is certified, so the result is worded "checked", never "verified".

  python cert_check.py            dry run: prints what it would write
  python cert_check.py --write    saves cert_check text to trawl_products

Data files (not committed): ../certs/msc_fisheries.csv, ../certs/asc_farms.csv
Needs DATABASE_URL in backend/.env.
"""
import argparse, csv, os, re, sys
from datetime import date
try:
    from dotenv import load_dotenv; load_dotenv()
except ImportError:
    pass

HERE = os.path.dirname(os.path.abspath(__file__))
CERTS = os.path.join(HERE, "..", "certs")

GEAR_FAMILIES = {  # our method label (grading.METHOD_LABEL) -> MSC gear words
    "pole and line": ["hooks and lines", "pots and traps"],
    "longline": ["hooks and lines"],
    "purse seine": ["surrounding nets", "purse"],
    "midwater trawl": ["trawls"],
    "bottom trawl": ["trawls", "dredges"],
    "gillnet": ["gillnets"],
}


def split_species(s):
    """'Albacore tuna (Thunnus alalunga)' -> ('albacore tuna', 'thunnus alalunga')"""
    s = (s or "").strip()
    m = re.match(r"^(.*?)\s*\((.*)\)\s*$", s)
    if m:
        return m.group(1).strip().lower(), m.group(2).strip().lower()
    return s.lower(), ""


def load_msc():
    out = []
    with open(os.path.join(CERTS, "msc_fisheries.csv"), newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if (r["Status (Unit of Certification)"] or "").strip() != "Certified":
                continue
            common, sci = split_species(r["Species"])
            out.append({"common": common, "sci": sci, "gear": (r["Gear Type"] or "").lower()})
    return out


def load_asc():
    out = []
    with open(os.path.join(CERTS, "asc_farms.csv"), newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if (r["Site_Status"] or "").strip() != "Certified":
                continue
            for part in re.split(r",\s*(?=[A-Z][a-z]+ [a-z]+ \()", r["Species"] or ""):
                common, sci = split_species(part)
                out.append({"common": common, "sci": sci, "country": (r["Country"] or "").lower()})
    return out


def norm_country(c):
    c = (c or "").lower().strip()
    for a, b in (("vietnam", "viet nam"), ("united states of america", "united states"),
                 ("usa", "united states"), ("u.s.", "united states"), ("uk", "united kingdom")):
        if c == a or a in c.split() or (len(a) > 3 and a in c):
            c = c.replace(a, b)
    return c


def species_match(product_species, rec):
    full = (product_species or "").lower()
    p = re.sub(r"\(.*?\)", "", full).strip()
    if "pollock" in full and "alaska" in full:
        p = "walleye pollock"  # MSC lists Alaska pollock under its other common name
    if len(p) < 4:
        return False
    for key in (rec["common"], rec["sci"]):
        if key and (p == key or (len(p) >= 5 and p in key) or (len(key) >= 5 and key in p)):
            return True
    return False


def gear_words(method_label):
    m = (method_label or "").lower()
    for k, words in GEAR_FAMILIES.items():
        if k in m:
            return words
    return None


def check_msc(species, method, msc):
    hits = [r for r in msc if species_match(species, r)]
    if not hits:
        return None
    words = gear_words(method)
    if words:
        gear_hits = [r for r in hits if any(w in r["gear"] for w in words)]
        if gear_hits:
            return f"MSC: {len(gear_hits)} certified fisheries for this species and catch method"
    return f"MSC: {len(hits)} certified fisheries for this species"


def check_asc(species, origin, asc):
    hits = [r for r in asc if species_match(species, r)]
    if not hits:
        return None
    o = norm_country(origin)
    guessy = any(w in o for w in ("unknown", "not specified", "unspecified", "likely", "probably", "or ", "based on", "?"))
    if o and not guessy and len(o) <= 30:
        c_hits = [r for r in hits if r["country"] and (r["country"] == o or r["country"] in o or o in r["country"])]
        if c_hits:
            return f"ASC: {len(c_hits)} certified farms for this species in {c_hits[0]['country'].title()}"
    return f"ASC: {len(hits)} certified farms for this species"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--write", action="store_true")
    args = ap.parse_args()
    import psycopg2
    msc, asc = load_msc(), load_asc()
    print(f"loaded {len(msc):,} certified MSC fishery units, {len(asc):,} certified ASC farm-species rows")
    conn = psycopg2.connect(os.getenv("DATABASE_URL"), connect_timeout=15)
    cur = conn.cursor()
    cur.execute("ALTER TABLE trawl_products ADD COLUMN IF NOT EXISTS cert_check TEXT")
    cur.execute("""SELECT barcode, species, fishing_method, origin_country, certifications
                   FROM trawl_products
                   WHERE certifications ~* '\\m(MSC|ASC)\\M|stewardship'""")
    rows = cur.fetchall()
    print(f"{len(rows):,} products name an MSC or ASC certification")
    updates, tally = [], {"checked": 0, "no_match": 0}
    stamp = date.today().isoformat()
    for barcode, species, method, origin, certs in rows:
        c = certs or ""
        notes = []
        if re.search(r"\bMSC\b|Marine Stewardship", c, re.I):
            n = check_msc(species, method, msc)
            if n: notes.append(n)
        if re.search(r"\bASC\b|Aquaculture Stewardship", c, re.I):
            n = check_asc(species, origin, asc)
            if n: notes.append(n)
        if notes:
            tally["checked"] += 1
            updates.append((" · ".join(notes) + f" (checked {stamp})", barcode))
        else:
            tally["no_match"] += 1
    print(tally)
    for text, bc in updates[:15]:
        print(" ", bc, "|", text)
    if args.write and updates:
        cur.executemany("UPDATE trawl_products SET cert_check = %s WHERE barcode = %s", updates)
        conn.commit()
        print(f"wrote {len(updates):,} rows")
    elif not args.write:
        print("(dry run: nothing written; add --write)")
    conn.close()


if __name__ == "__main__":
    main()
