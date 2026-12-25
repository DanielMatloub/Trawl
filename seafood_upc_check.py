import csv, sys, collections
csv.field_size_limit(10**9)
total=0; cats=collections.Counter(); brands=collections.Counter(); upcs=set()
with open(sys.argv[1], newline="", encoding="utf-8") as f:
    for row in csv.DictReader(f):
        total+=1
        cat=(row.get("branded_food_category") or "").lower()
        if "fish" in cat or "seafood" in cat:
            upc=(row.get("gtin_upc") or "").strip()
            if upc:
                upcs.add(upc); cats[row["branded_food_category"]]+=1; brands[row.get("brand_owner") or "?"]+=1
print(f"Total branded products: {total:,}")
print(f"Seafood-category products with a UPC: {len(upcs):,}")
print("\nTop categories:")
for c,n in cats.most_common(10): print(f"  {n:6,}  {c}")
print("\nTop brand owners:")
for b,n in brands.most_common(10): print(f"  {n:6,}  {b}")
