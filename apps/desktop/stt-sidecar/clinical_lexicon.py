"""
BD clinic pronunciation lexicon for local Whisper STT.

Whisper often mangles short Bangladesh brand names (Seclo→cyclo, Fexo→faxo).
This module:
  - biases decoding via INITIAL_PROMPT + HOTWORDS
  - rewrites known mishears
  - fuzzy-matches short tokens onto curated chamber brands
"""

from __future__ import annotations

import re
from typing import Optional

# Curated high-frequency chamber brands (canonical display form).
BD_BRANDS: tuple[str, ...] = (
    # Analgesic / antipyretic
    "Napa",
    "Ace",
    "Reset",
    "Xpa",
    # PPI / GI
    "Seclo",
    "Losec",
    "Maxpro",
    "Sergel",
    "Pantonix",
    "Exium",
    "Domperon",
    "Omidon",
    # Antibiotic / antiprotozoal
    "Amodis",
    "Amoxil",
    "Moxacil",
    "Azithrocin",
    "Zithrin",
    "Ciprocin",
    "Neogyl",
    "Flagyl",
    # Respiratory / allergy
    "Fexo",
    "Allegra",
    "Fenadin",
    "Histacin",
    "Cetirizine",
    "Montair",
    "Monas",
    "Salbutamol",
    "Bexitra",
    # Cardio / metabolic
    "Amlodipine",
    "Amdocal",
    "Camlo",
    "Losartan",
    "Osartil",
    "Atorva",
    "Rosuastin",
    "Metformin",
    "Comet",
    "Diamicron",
    # Pain / steroid
    "Napa Extra",
    "Ace Plus",
    "Flamyd",
    "Diclofenac",
    "Prednisolone",
    # Generics often spoken as brands
    "Paracetamol",
    "Omeprazole",
    "Pantoprazole",
    "Esomeprazole",
    "Azithromycin",
    "Amoxicillin",
    "Fexofenadine",
    "Ciprofloxacin",
    "Metronidazole",
    "Ibuprofen",
)

# Explicit Whisper/SAPI mishears → canonical brand (highest priority).
# Include spaced / doubled forms Whisper invents.
EXPLICIT_MISHEARS: dict[str, str] = {
    # Seclo
    "cyclo": "Seclo",
    "sicklo": "Seclo",
    "seeklo": "Seclo",
    "siclo": "Seclo",
    "seklo": "Seclo",
    "ceklo": "Seclo",
    "siklo": "Seclo",
    "syclo": "Seclo",
    "sucklo": "Seclo",
    "psycho": "Seclo",
    "circle": "Seclo",
    "seclo": "Seclo",
    "seeclo": "Seclo",
    "seecclo": "Seclo",
    # Fexo (fexofenadine) — Whisper: faxo, fekso, pexo…
    "fexo": "Fexo",
    "faxo": "Fexo",
    "fekso": "Fexo",
    "fexxo": "Fexo",
    "fexso": "Fexo",
    "fexco": "Fexo",
    "pexo": "Fexo",
    "phexo": "Fexo",
    "fexoh": "Fexo",
    "fexoe": "Fexo",
    "fexofenadine": "Fexo",
    "fexofenadin": "Fexo",
    "faxofenadine": "Fexo",
    "allegra": "Allegra",
    "fenadin": "Fenadin",
    # Napa
    "napa": "Napa",
    "napper": "Napa",
    "napha": "Napa",
    "knapper": "Napa",
    "neighbour": "Napa",
    "nepa": "Napa",
    # Amodis
    "amodis": "Amodis",
    "amodas": "Amodis",
    "amodes": "Amodis",
    "amodous": "Amodis",
    # Losec / Maxpro
    "losec": "Losec",
    "lowsec": "Losec",
    "maxpro": "Maxpro",
    "maxprow": "Maxpro",
    "sergel": "Sergel",
    "pantonix": "Pantonix",
    "exium": "Exium",
    # Antibiotics
    "amoxil": "Amoxil",
    "moxacil": "Moxacil",
    "azithrocin": "Azithrocin",
    "zithrin": "Zithrin",
    "ciprocin": "Ciprocin",
    "neogyl": "Neogyl",
    "flagyl": "Flagyl",
    # Others
    "montair": "Montair",
    "monas": "Monas",
    "histacin": "Histacin",
    "amdocal": "Amdocal",
    "camlo": "Camlo",
    "osartil": "Osartil",
    "comet": "Comet",
    "omidon": "Omidon",
    "domperon": "Domperon",
}

# Regex multi-word / messy forms (applied before token fuzzy).
REGEX_FIXES: list[tuple[re.Pattern[str], str]] = [
    (
        re.compile(
            r"\b(?:cyclo|sicklo|seeklo|siclo|seklo|ceklo|sucklo|siklo|syclo|"
            r"see\s*clo|sea\s*clo|c\s*clo|psycho|circle|cycloo?|seclo)\b",
            re.I,
        ),
        "Seclo",
    ),
    (
        re.compile(
            r"\b(?:fexo|faxo|fekso|fexxo|fexso|fexco|pexo|phexo|"
            r"fex\s*o|fax\s*o|fex\s*oh|f\s*exo|"
            r"fexofenadin(?:e)?|faxofenadin(?:e)?)\b",
            re.I,
        ),
        "Fexo",
    ),
    (re.compile(r"\b(?:napa|napper|napha|knapper|nepa)\b", re.I), "Napa"),
    (re.compile(r"\b(?:amodis|a\s*modest|amodas|amodes|amodous)\b", re.I), "Amodis"),
    (re.compile(r"\bmetaformin\b|\bmetforman\b|\bmet\s*formin\b", re.I), "Metformin"),
    (re.compile(r"\bamox[iy]cill?in\b|\bamoxycillin\b", re.I), "Amoxicillin"),
    (re.compile(r"\bom[ei]prazol(?:e)?\b", re.I), "Omeprazole"),
    (re.compile(r"\bpant[oa]prazol(?:e)?\b", re.I), "Pantoprazole"),
    (re.compile(r"\besom[ei]prazol(?:e)?\b", re.I), "Esomeprazole"),
    (re.compile(r"\bibuprofin\b", re.I), "Ibuprofen"),
    (re.compile(r"\bdiclofenack?\b", re.I), "Diclofenac"),
    (re.compile(r"\bazithro(?:mycin)?\b", re.I), "Azithromycin"),
    (re.compile(r"\bcipro(?:floxacin)?\b", re.I), "Ciprofloxacin"),
    (re.compile(r"\bamlodipin(?:e)?\b", re.I), "Amlodipine"),
    (re.compile(r"\bparacetam[oa]l\b|\bacetaminophen\b", re.I), "Paracetamol"),
    (re.compile(r"\btwice\s*a\s*day\b", re.I), "twice daily"),
    (re.compile(r"\bonce\s*a\s*day\b", re.I), "once daily"),
    (re.compile(r"\bafter\s*the\s*food\b", re.I), "after food"),
    (re.compile(r"\bbefore\s*the\s*food\b", re.I), "before food"),
    (re.compile(r"\bhigh\s*b\.?\s*p\.?\b", re.I), "hypertension"),
    (re.compile(r"\bblood\s*pressure\b", re.I), "blood pressure"),
]


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", (s or "").lower())


def _consonant_skeleton(s: str) -> str:
    """Rough phonetic skeleton for short BD brands (fexo≈faxo→fx)."""
    n = _norm(s)
    if not n:
        return ""
    n = n.replace("ph", "f").replace("cks", "x").replace("ks", "x").replace("cs", "x")
    n = n.translate(str.maketrans({"c": "k", "q": "k", "z": "s"}))
    out = [n[0]]
    for ch in n[1:]:
        if ch in "aeiou":
            continue
        if ch != out[-1]:
            out.append(ch)
    return "".join(out)

def _edit_distance(a: str, b: str) -> int:
    if a == b:
        return 0
    if not a:
        return len(b)
    if not b:
        return len(a)
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(
                min(
                    cur[j - 1] + 1,
                    prev[j] + 1,
                    prev[j - 1] + (0 if ca == cb else 1),
                )
            )
        prev = cur
    return prev[-1]


# Never rewrite ordinary clinical English into a brand via fuzzy match.
_STOPWORDS = {
    "extra",
    "plus",
    "after",
    "before",
    "daily",
    "once",
    "twice",
    "three",
    "times",
    "days",
    "day",
    "food",
    "with",
    "meals",
    "the",
    "for",
    "and",
    "mg",
    "ml",
    "tab",
    "cap",
    "tablet",
    "syrup",
    "fever",
    "cough",
    "pain",
    "headache",
}


def fuzzy_brand(token: str) -> Optional[str]:
    n = _norm(token)
    if len(n) < 3 or len(n) > 20:
        return None
    if n in _STOPWORDS:
        return None
    if n in EXPLICIT_MISHEARS:
        return EXPLICIT_MISHEARS[n]

    sk = _consonant_skeleton(n)
    best: Optional[str] = None
    best_score = 99.0

    for brand in BD_BRANDS:
        bn = _norm(brand)
        if not bn or " " in brand.lower():
            continue
        d = _edit_distance(n, bn)
        limit = 1 if len(bn) <= 4 else (2 if len(bn) <= 8 else 2)
        bsk = _consonant_skeleton(bn)
        same_skeleton = bool(sk and bsk and sk == bsk)
        # Require shared first letter OR matching skeleton (allows fexo↔faxo;
        # cyclo↔Seclo is handled only via EXPLICIT_MISHEARS).
        if d > 0 and n[0] != bn[0] and not same_skeleton:
            continue
        score = float(d)
        if same_skeleton:
            score -= 0.6
        if d <= limit and score < best_score:
            best_score = score
            best = brand
    return best


def repair_clinical(text: str) -> str:
    t = re.sub(r"\s{2,}", " ", (text or "").strip())
    t = re.sub(r"\b(\w+)(?:\s+\1\b)+", r"\1", t, flags=re.I)
    # Multi-word brands first
    t = re.sub(r"\bnapa\s+extra\b", "Napa Extra", t, flags=re.I)
    t = re.sub(r"\bace\s+plus\b", "Ace Plus", t, flags=re.I)
    for pat, rep in REGEX_FIXES:
        t = pat.sub(rep, t)

    parts = t.split()
    out: list[str] = []
    for p in parts:
        core = re.sub(r"^[^\w]+|[^\w]+$", "", p)
        hit = fuzzy_brand(core) if core else None
        if hit:
            out.append(p.replace(core, hit, 1) if core in p else hit)
        else:
            out.append(p)
    return " ".join(out).strip()


def build_initial_prompt() -> str:
    brands = ", ".join(BD_BRANDS[:40])
    return (
        "Bangladesh clinic prescription dictation. "
        "Say brand names clearly: Seclo (not cyclo), Fexo (not faxo), Napa, Amodis. "
        f"Common brands: {brands}. "
        "Also: after food, before food, twice daily, once daily, fever, cough, diabetes, hypertension. "
        "Bangla: জ্বর, কাশি, মাথাব্যথা, খাবারের পরে, খাবারের আগে।"
    )


def build_hotwords() -> str:
    # Repeat high-confusion brands so the decoder leans toward them.
    priority = ["Seclo", "Seclo", "Fexo", "Fexo", "Napa", "Napa", "Amodis", "Maxpro", "Losec"]
    rest = [b for b in BD_BRANDS if b not in {"Seclo", "Fexo", "Napa", "Amodis", "Maxpro", "Losec"}]
    return " ".join(priority + rest)
