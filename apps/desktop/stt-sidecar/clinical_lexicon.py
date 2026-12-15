"""
BD clinic pronunciation lexicon for local Whisper STT.

Whisper often mangles short Bangladesh brand names (Seclo→cyclo, Fexo→faxo).
This module:
  - loads the project formulary catalog (drug_catalog.json) — all active brands
  - biases decoding via INITIAL_PROMPT + HOTWORDS (top / priority brands)
  - rewrites known mishears
  - fuzzy-matches short spoken tokens onto formulary brands/generics

This is lexicon catch-up, not neural fine-tuning of Whisper/Qwen.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Optional

# Curated high-frequency chamber brands (always prioritized in prompt/hotwords).
BD_BRANDS: tuple[str, ...] = (
    "Napa",
    "Ace",
    "Reset",
    "Xpa",
    "Seclo",
    "Losec",
    "Maxpro",
    "Sergel",
    "Pantonix",
    "Exium",
    "Domperon",
    "Omidon",
    "Amodis",
    "Amoxil",
    "Moxacil",
    "Azithrocin",
    "Zithrin",
    "Ciprocin",
    "Neogyl",
    "Flagyl",
    "Fexo",
    "Allegra",
    "Fenadin",
    "Histacin",
    "Cetirizine",
    "Montair",
    "Monas",
    "Salbutamol",
    "Bexitra",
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
    "Napa Extra",
    "Ace Plus",
    "Flamyd",
    "Diclofenac",
    "Prednisolone",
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

EXPLICIT_MISHEARS: dict[str, str] = {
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
    "napa": "Napa",
    "napper": "Napa",
    "napha": "Napa",
    "knapper": "Napa",
    "neighbour": "Napa",
    "nepa": "Napa",
    "amodis": "Amodis",
    "amodas": "Amodis",
    "amodes": "Amodis",
    "amodous": "Amodis",
    "losec": "Losec",
    "lowsec": "Losec",
    "maxpro": "Maxpro",
    "maxprow": "Maxpro",
    "sergel": "Sergel",
    "pantonix": "Pantonix",
    "exium": "Exium",
    "amoxil": "Amoxil",
    "moxacil": "Moxacil",
    "azithrocin": "Azithrocin",
    "zithrin": "Zithrin",
    "ciprocin": "Ciprocin",
    "neogyl": "Neogyl",
    "flagyl": "Flagyl",
    "montair": "Montair",
    "monas": "Monas",
    "histacin": "Histacin",
    "histasin": "Histacin",
    "histasine": "Histacin",
    "amdocal": "Amdocal",
    "camlo": "Camlo",
    "osartil": "Osartil",
    "comet": "Comet",
    "omidon": "Omidon",
    "domperon": "Domperon",
}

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
    "give",
    "take",
    "patient",
    "doctor",
    # Spoken numbers / doses — never rewrite into a brand
    "one",
    "two",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "twenty",
    "thirty",
    "forty",
    "fifty",
    "hundred",
    "half",
}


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
    if abs(len(a) - len(b)) > 3:
        return 99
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


_PRIORITY_NORMS = {_norm(b) for b in BD_BRANDS}


class DrugCatalog:
    """Formulary-backed brand/generic index for spoken catch-up."""

    def __init__(self) -> None:
        self.brands: list[str] = list(BD_BRANDS)
        self.generics: list[str] = []
        self.exact: dict[str, str] = {}
        self.by_initial: dict[str, list[tuple[str, str, str]]] = {}
        self.by_skeleton: dict[str, list[str]] = {}
        self.hotword_brands: list[str] = list(BD_BRANDS)
        self.loaded_from: str = "(seed BD_BRANDS only)"
        self.brand_count = len(BD_BRANDS)
        self._rebuild_indexes(self.brands, [])

    def _rebuild_indexes(self, brands: list[str], generics: list[str]) -> None:
        self.brands = brands
        self.generics = generics
        self.exact = {}
        self.by_initial = {}
        self.by_skeleton = {}

        def add_name(name: str, is_brand: bool) -> None:
            n = _norm(name)
            if len(n) < 3 or len(n) > 32:
                return
            # Prefer first-seen / shorter display for exact key
            if n not in self.exact or (is_brand and len(name) < len(self.exact[n])):
                self.exact[n] = name
            if " " in name:
                return  # multi-word handled via regex / join paths
            sk = _consonant_skeleton(n)
            init = n[0]
            self.by_initial.setdefault(init, []).append((n, sk, name))
            if sk:
                self.by_skeleton.setdefault(sk, []).append(name)

        for b in brands:
            add_name(b, True)
        for g in generics:
            add_name(g, False)

        self.brand_count = len(brands)

    def load(self, path: Optional[Path] = None) -> None:
        data_path = path or (Path(__file__).resolve().parent / "data" / "drug_catalog.json")
        if not data_path.is_file():
            return
        try:
            raw = json.loads(data_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return

        catalog_brands = [str(x).strip() for x in (raw.get("brands") or []) if str(x).strip()]
        catalog_generics = [
            str(x).strip() for x in (raw.get("generics") or []) if str(x).strip()
        ]

        # Merge curated first, then full formulary (dedupe by norm).
        merged: list[str] = []
        seen: set[str] = set()
        for name in list(BD_BRANDS) + catalog_brands:
            key = _norm(name)
            if not key or key in seen:
                continue
            seen.add(key)
            merged.append(name)

        gen_merged: list[str] = []
        gen_seen: set[str] = set()
        for name in catalog_generics:
            key = _norm(name)
            if not key or key in gen_seen or key in seen:
                continue
            gen_seen.add(key)
            gen_merged.append(name)

        meta = raw.get("brandMeta") or []
        hot: list[str] = []
        hot_seen: set[str] = set()
        for b in BD_BRANDS:
            k = _norm(b)
            if k and k not in hot_seen and " " not in b:
                hot_seen.add(k)
                hot.append(b)
        for row in meta:
            name = str((row or {}).get("name") or "").strip()
            if not name or " " in name:
                continue
            k = _norm(name)
            if not k or k in hot_seen:
                continue
            hot_seen.add(k)
            hot.append(name)
            if len(hot) >= 220:
                break

        self.hotword_brands = hot
        self.loaded_from = str(data_path)
        self._rebuild_indexes(merged, gen_merged)

    def resolve(self, token: str) -> Optional[str]:
        n = _norm(token)
        if len(n) < 3 or len(n) > 24:
            return None
        if n in _STOPWORDS:
            return None
        if n in EXPLICIT_MISHEARS:
            return EXPLICIT_MISHEARS[n]
        if n in self.exact:
            return self.exact[n]

        sk = _consonant_skeleton(n)

        def score_name(name: str) -> Optional[float]:
            bn = _norm(name)
            if not bn:
                return None
            d = _edit_distance(n, bn)
            limit = 1 if len(bn) <= 4 else (2 if len(bn) <= 8 else 2)
            bsk = _consonant_skeleton(bn)
            same_skeleton = bool(sk and bsk and sk == bsk)
            if d > 0 and n[0] != bn[0] and not same_skeleton:
                return None
            if d > limit:
                return None
            score = float(d)
            if same_skeleton:
                score -= 0.6
            if abs(len(bn) - len(n)) > 2:
                score += 0.5
            # Prefer curated chamber brands / prompt list on ties.
            if bn in _PRIORITY_NORMS:
                score -= 0.35
            return score

        # Skeleton bucket first (fexo/faxo), then same-initial brands.
        pool: list[str] = []
        if sk and sk in self.by_skeleton:
            pool.extend(self.by_skeleton[sk])
        pool.extend(name for _, _, name in self.by_initial.get(n[0], []))

        def best_of(names: list[str]) -> Optional[str]:
            winner: Optional[str] = None
            win_score = 99.0
            seen: set[str] = set()
            for name in names:
                if name in seen:
                    continue
                seen.add(name)
                score = score_name(name)
                if score is None:
                    continue
                if score < win_score:
                    win_score = score
                    winner = name
            return winner

        # Prefer curated chamber brands when they are a close match.
        priority_hit = best_of(
            [b for b in BD_BRANDS if " " not in b and _norm(b)[:1] == n[:1]]
        )
        if priority_hit is not None:
            return priority_hit
        return best_of(pool)


CATALOG = DrugCatalog()
CATALOG.load()


def fuzzy_brand(token: str) -> Optional[str]:
    return CATALOG.resolve(token)


def repair_clinical(text: str) -> str:
    t = re.sub(r"\s{2,}", " ", (text or "").strip())
    t = re.sub(r"\b(\w+)(?:\s+\1\b)+", r"\1", t, flags=re.I)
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
    # Keep this SHORT — Whisper encoder context is ~448 positions; a long prompt
    # + audio raises "No position encodings are defined for positions >= 448"
    # and desktop then falls back to the slow Chrome helper window.
    core = ", ".join(BD_BRANDS[:24])
    prompt = (
        "BD clinic Rx dictation. Brands: Seclo not cyclo, Fexo not faxo, "
        f"Napa, Amodis. {core}. After food, twice daily."
    )
    return prompt[:220]


def build_hotwords() -> str:
    priority = [
        "Seclo",
        "Seclo",
        "Fexo",
        "Fexo",
        "Napa",
        "Napa",
        "Amodis",
        "Maxpro",
        "Losec",
        "Pantonix",
        "Sergel",
        "Neoceptin",
        "Filmet",
        "Ciprocin",
        "Azithrocin",
        "Napa Extra",
        "Ace",
        "Ace Plus",
    ]
    rest = [
        b
        for b in CATALOG.hotword_brands
        if b not in set(priority) and " " not in b
    ]
    # Broader hotword set for BD accent Mic; full formulary still via repair_clinical.
    return " ".join(priority + rest[:64])


def catalog_stats() -> dict[str, object]:
    return {
        "brands": CATALOG.brand_count,
        "generics": len(CATALOG.generics),
        "exactKeys": len(CATALOG.exact),
        "hotwords": len(CATALOG.hotword_brands),
        "loadedFrom": CATALOG.loaded_from,
    }
