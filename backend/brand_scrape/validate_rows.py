"""Checks brand_products.csv before anything is imported.

Run: python3 validate_rows.py
- every UPC must pass the GTIN check digit
- every row with attributes must name at least one source URL
- prints rows that still need work
Nothing here touches the database.
"""
import csv, sys, os

HERE = os.path.dirname(os.path.abspath(__file__))

def check_ok(code):
    if not code.isdigit() or len(code) not in (8, 12, 13, 14):
        return False
    total, w = 0, 3
    for ch in reversed(code[:-1]):
        total += int(ch) * w
        w = 4 - w
    return (10 - total % 10) % 10 == int(code[-1])

bad, todo, seen = 0, [], set()
with open(os.path.join(HERE, "brand_products.csv"), newline="") as f:
    for r in csv.DictReader(f):
        name = f'{r["brand"]} {r["product_name"]}'
        if r["upc"]:
            if not check_ok(r["upc"]):
                print("BAD CHECK DIGIT:", name, r["upc"]); bad += 1
            if r["upc"] in seen:
                print("DUPLICATE UPC:", name, r["upc"]); bad += 1
            seen.add(r["upc"])
        else:
            todo.append(name + ": no UPC")
        has_attr = any(r[k] for k in ("species", "catch_method", "origin", "labels_claimed"))
        if has_attr and not r["attribute_sources"]:
            print("NO SOURCE FOR ATTRIBUTES:", name); bad += 1
        if not r["catch_method"]:
            todo.append(name + ": no catch method")
print(f"{len(seen)} UPCs checked, {bad} problems")
print("\n".join("todo: " + t for t in todo))
sys.exit(1 if bad else 0)
