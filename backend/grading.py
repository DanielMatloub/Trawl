"""Rubric-based sustainability grading.

The AI only reports FACTS about a product (species, wild/farmed, method, origin,
certification named in the data, species status). The grade itself is computed
here, from fixed rules, so the same facts always give the same grade.
This is a rough rubric based on general Seafood Watch-style principles, not an
official rating.
"""
import re

METHOD_POINTS = {
    "pole_line_troll_trap": 35,
    "purse_seine": 28,
    "midwater_trawl": 22,
    "gillnet": 20,
    "longline": 15,
    "bottom_trawl_dredge": 8,
    "wild_unknown": 15,
    "farmed_shellfish_closed": 38,
    "farmed_certified_finfish": 28,
    "farmed_net_pen": 18,
    "farmed_shrimp": 10,
    "farmed_unknown": 12,
    "unknown": None,
}
STATUS_POINTS = {"healthy": 35, "moderate": 18, "unknown": 18, "vulnerable": 0, "endangered": 0}
WELL_MANAGED = {"usa", "united states", "alaska", "new zealand", "iceland", "norway",
                "canada", "australia"}
ALWAYS_F = ("shark", "bluefin", "orange roughy", "eel")

FACT_FIELDS = """  "is_seafood": true or false (false if the main ingredient is not fish or shellfish),
  "species": "common name of the species, or 'Unknown'",
  "wild_or_farmed": "wild, farmed, or unknown",
  "method": one of: pole_line_troll_trap, purse_seine, midwater_trawl, gillnet, longline, bottom_trawl_dredge, wild_unknown, farmed_shellfish_closed, farmed_certified_finfish, farmed_net_pen, farmed_shrimp, farmed_unknown, unknown,
  "origin_country": "country or region of origin, or 'Unknown' if the data does not say",
  "certification": "MSC, ASC, BAP, or None (only if named in the product name, brand or ingredients data)",
  "species_status": "healthy, moderate, unknown, vulnerable, or endangered (wild stock status of the species; for farmed products use moderate, since wild stock status does not apply)",
  "environmental_impact": "3-4 sentence plain English assessment; do not mention a letter grade",
  "confidence": "medium or low (never high: inferred from label text only)\""""


# Typical method for species where it is overwhelmingly one way. Used only when the
# label does not say; the result is flagged as inferred.
TYPICAL_METHOD = [
    ("pollock", "midwater_trawl"), ("atlantic salmon", "farmed_net_pen"),
    ("pink salmon", "gillnet"), ("sockeye", "gillnet"), ("chum salmon", "gillnet"),
    ("coho", "gillnet"), ("catfish", "farmed_unknown"), ("tilapia", "farmed_unknown"),
    ("mussel", "farmed_shellfish_closed"), ("oyster", "farmed_shellfish_closed"),
    ("whiteleg", "farmed_shrimp"), ("vannamei", "farmed_shrimp"),
    ("halibut", "longline"), ("herring", "purse_seine"), ("anchov", "purse_seine"),
    ("sardine", "purse_seine"),
]
UNSTATED = ("unknown", "wild_unknown", "farmed_unknown")
GENERIC = ("unspecified", "species unknown")
GENERIC_EXACT = {"shrimp", "crab", "crab meat", "fish", "seafood", "tuna", "unknown", "lobster"}


HEDGE_WORDS = ("cannot", "can't", "depending", "may ", "might", "some ", "unclear", "not confirmed",
               "unconfirmed", "possibly", "likely", "unknown", "not specified", "policy")


def clean_cert(text):
    """Only a short, plain certification counts: MSC, ASC, BAP. Hedged prose does not."""
    t = (text or "").strip()
    if not t or len(t) > 60 or any(w in t.lower() for w in HEDGE_WORDS):
        return "None known"
    found = []
    for name in ("MSC", "ASC", "BAP"):
        if re.search(r"\b" + name + r"\b", t.upper()):
            found.append(name)
    return ", ".join(found) if found else "None known"


def clean_origin(text):
    o = (text or "").strip()
    low = o.lower()
    if not o or len(o) > 40 or any(w in low for w in ("unknown", "not specified", "unspecified", "likely", "probably", " or ", "based on")):
        return "Unknown"
    return o


def compute_grade(f):
    """Return (grade, points, note). grade is 'N/A' when there is not enough info."""
    species = (f.get("species") or "").lower()
    method = f.get("method") or "unknown"
    if method not in METHOD_POINTS:
        method = "unknown"
    if species in ("", "unknown") and method == "unknown":
        return "D", 20, "low_transparency"
    note = ""
    cert = clean_cert(f.get("certification")).upper()
    certified = any(c in cert for c in ("MSC", "ASC", "BAP"))
    if method == "farmed_certified_finfish" and not certified:
        method = "farmed_unknown"
    if method in UNSTATED + ("unknown",):
        if f.get("wild_or_farmed") == "farmed" and method == "unknown":
            method = "farmed_unknown"
        for key, m in TYPICAL_METHOD:
            if key in species and not (f.get("wild_or_farmed") == "farmed" and not m.startswith("farmed")):
                method, note = m, "typical_method"
                break
    origin = clean_origin(f.get("origin_country")).lower()
    known_origin = origin not in ("", "unknown") and "unknown" not in origin
    if (method in UNSTATED + ("unknown",) and not known_origin and not certified and
            (species.strip() in GENERIC_EXACT or any(g in species for g in GENERIC))):
        return "D", 25, "low_transparency"
    mp = METHOD_POINTS[method]
    if mp is None:
        mp = 15
    status = (f.get("species_status") or "unknown").lower()
    if f.get("wild_or_farmed") == "farmed" or method.startswith("farmed"):
        if status in ("vulnerable", "endangered"):
            status = "moderate"
    sp = STATUS_POINTS.get(status, 18)
    cp = 20 if ("MSC" in cert or "ASC" in cert) else 10 if "BAP" in cert else 0
    op = 10 if any(w in origin for w in WELL_MANAGED) else 0
    pts = mp + sp + cp + op
    grade = "A" if pts >= 75 else "B" if pts >= 55 else "C" if pts >= 35 else "D" if pts >= 15 else "F"
    if any(w in species for w in ALWAYS_F):
        grade, note = "F", "species_override"
    elif status in ("vulnerable", "endangered") and grade in ("A", "B", "C"):
        grade, note = "D", "species_cap"
    return grade, pts, note


METHOD_LABEL = {
    "pole_line_troll_trap": "Pole and line, troll or trap", "purse_seine": "Purse seine",
    "midwater_trawl": "Midwater trawl", "gillnet": "Gillnet", "longline": "Longline",
    "bottom_trawl_dredge": "Bottom trawl or dredge", "wild_unknown": "Wild-caught (method not stated)",
    "farmed_shellfish_closed": "Farmed shellfish", "farmed_certified_finfish": "Certified farmed",
    "farmed_net_pen": "Farmed (net pen)", "farmed_shrimp": "Farmed shrimp",
    "farmed_unknown": "Farmed (method not stated)", "unknown": "Unknown",
}


def build_result(f, extra=None):
    """Turn AI facts into the dict the app and database use."""
    grade, pts, note = compute_grade(f)
    method = f.get("method") or "unknown"
    cert = clean_cert(f.get("certification"))
    out = {
        "species": f.get("species"),
        "origin_country": clean_origin(f.get("origin_country")),
        "fishing_method": METHOD_LABEL.get(method, "Unknown"),
        "sustainability_score": grade,
        "environmental_impact": f.get("environmental_impact"),
        "certifications": "None known" if cert.strip().lower() in ("none", "") else cert,
        "confidence": "low" if note == "low_transparency" else (f.get("confidence") or "low"),
        "grade_note": note or None,
    }
    out.update(extra or {})
    return out
