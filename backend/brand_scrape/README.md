# Brand data pass (review file, nothing imported)

Status: a hand-collected starter set, not a scraper. Nothing here has been written to the database.

## What is in this folder
- `brand_products.csv`: 12 tuna products from 5 brands, with a source URL for every attribute and every UPC.
- `brand_facts.csv`: brand-level claims (for example Wild Planet's catch-method policy) with the page they came from.
- `validate_rows.py`: check-digit and source check. Run `python3 validate_rows.py` after any edit.

## What I could and could not do
- I could not read any brand's robots.txt or terms page from this setup (the page reader only opens links that a search returns, and the shell is blocked from these sites). So the terms of every brand site are **unverified**. Nothing was crawled automatically: I read individual product pages that search turned up, one at a time, and kept only facts (species, method, origin, labels) plus the URL.
- Brand sites mostly do not print UPCs. The UPCs here come from retailer listings and Open Food Facts, each cited in `upc_source`, and every one passes the check-digit test.
- The `review_status` column says where a claim comes from. "Claim from ..." means the company or a retailer said it. It is not verified, and the app should keep calling these "claim", never "verified".

## Findings that change the plan
1. Retail pages rarely state catch method or origin. Only Wild Planet and Safe Catch publish sourcing statements, and those apply to the whole brand. A per-product scraper would mostly return blanks.
2. Better route: take UPCs from Open Food Facts (open data; the backend already queries it) and attach the brand-level claims in `brand_facts.csv` to the matching brand. Open Food Facts data is under ODbL, which needs attribution, so check your attribution wording first.
3. Safe Catch's MSC claim and Chicken of the Sea's MSC wording should go through the existing MSC claim check before they appear as anything stronger than a claim.

## Decisions (made 2026-12-26)
- No brand contact for now.
- A brand-level claim is applied to a product only when that product's own label or listing repeats it. Otherwise the product keeps "not stated", and `brand_facts.csv` stays a reference list, not an automatic fill.
