"""Run the new rubric on a random sample of USDA seafood products (no DB writes).
  python rubric_test.py --data-dir ../usda/FoodData_Central_branded_food_csv_2026-10-29 --n 100
"""
import argparse, csv, json, os, random, collections
from concurrent.futures import ThreadPoolExecutor
try:
    from dotenv import load_dotenv; load_dotenv()
except ImportError:
    pass
import anthropic
from seed_from_usda import load_candidates, MODEL
from grading import compute_grade, FACT_FIELDS

def prompt(p):
    return f"""You are a seafood sustainability expert. Report FACTS about this grocery product from the USDA branded foods database. You only have the name, brand and ingredients, so do not invent specifics the data cannot support; use 'unknown' when the data does not say. Do NOT assign a grade.

- Name: {p['name']}
- Brand: {p['brand']} (owner: {p['owner']})
- Category: {p['category']}
- Ingredients: {p['ingredients']}

Respond with ONLY a JSON object, no markdown:
{{
{FACT_FIELDS}
}}"""

def run(client, p):
    try:
        r = client.messages.create(model=MODEL, max_tokens=600, messages=[{"role": "user", "content": prompt(p)}])
        t = r.content[0].text.strip().strip("`")
        if t.startswith("json"): t = t[4:]
        return p, json.loads(t), r.usage
    except Exception as e:
        return p, {"error": str(e)[:100]}, None

ap = argparse.ArgumentParser(); ap.add_argument("--data-dir", required=True); ap.add_argument("--n", type=int, default=100)
a = ap.parse_args()
random.seed(7)
cands = load_candidates(a.data_dir)
sample = random.sample(cands, a.n)
client = anthropic.Anthropic()
with ThreadPoolExecutor(8) as ex:
    res = list(ex.map(lambda p: run(client, p), sample))
rows, tin, tout = [], 0, 0
for p, f, u in res:
    if u: tin += u.input_tokens; tout += u.output_tokens
    if "error" in f or f.get("is_seafood") is False: 
        continue
    g, pts, note = compute_grade(f)
    rows.append({"upc": p["upc"], "name": p["name"][:45], "grade": g, "points": pts, "species": f.get("species"),
                 "method": f.get("method"), "origin": f.get("origin_country"), "status": f.get("species_status"), "farmed": f.get("wild_or_farmed"), "note": note})
with open("rubric_test_results.csv", "w", newline="") as fh:
    w = csv.DictWriter(fh, fieldnames=list(rows[0].keys())); w.writeheader(); w.writerows(rows)
c = collections.Counter(r["grade"] for r in rows)
print(f"{len(rows)} graded of {a.n}; cost ~${(tin*3+tout*15)/1e6:.2f}")
for g in "ABCDF": print(g, c.get(g, 0), f"{100*c.get(g,0)/len(rows):.0f}%")
print("N/A (limited data)", c.get("N/A", 0), "| inferred method:", sum(1 for r in rows if "typical" in r["note"]))
print()
for r in rows[:40]: print(r["grade"], r["points"], "|", r["name"], "|", r["species"], "|", r["method"], "|", r["origin"], "|", r["status"], r["note"])
