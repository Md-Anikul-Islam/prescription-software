"""
Medicine-search interpretation: Whisper text → formulary candidates → Ollama pick.

Ollama on its own does not know Bangladeshi brand names and rewrites correct
ones (Sergel → Seclo, Naprosyn → Napa). Here the spoken words are first matched
by sound against the DGDA formulary, and Ollama chooses among those candidates.
The answer is always a real formulary name, so the medicine search finds it.
"""

from __future__ import annotations

import difflib
import json
import math
import os
import re
import urllib.request
from pathlib import Path
from typing import Any, Optional

OLLAMA_URL = os.environ.get("CLINICAL_OS_OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")
OLLAMA_MODEL = os.environ.get("CLINICAL_OS_LLM_MODEL", "qwen3:4b-instruct")
OLLAMA_TIMEOUT = float(os.environ.get("CLINICAL_OS_STT_LLM_TIMEOUT", "15"))
LLM_DISABLED = os.environ.get("CLINICAL_OS_LLM_DISABLE", "").strip() == "1"

# Frequently prescribed in Bangladeshi chambers. Only names found in the
# formulary are used, so a stale entry here cannot produce an empty search.
COMMON = """
Napa Ace Reset Xpa Fast Tamen Renova Pyrex Paracetamol Ibuprofen Diclofenac Clofenac Voltalin
Naproxen Naprosyn Ketorolac Rolac Ketonic Etoricoxib Etorix Tory Aceclofenac Flexi Tufnil
Tramadol Anadol Tolperisone Myolax Baclofen Baclon Flexibac Tizanidine
Seclo Losectil Proceptin Omeprazole Maxpro Sergel Nexum Esonix Exium Esomeprazole Pantonix Trupan
Pantoprazole Finix Rabeprazole Famotidine Sucralfate Xeldrin Entacyd
Domperidone Domperon Omidon Motigut Ondansetron Emistat Onaseron Metoclopramide
Tiemonium Algin Hyoscine Mebeverine Lactulose Avolac Bisacodyl Loperamide Imotil
Orsaline Zinc
Amoxicillin Moxacil Fimoxyl Amoxil Moxaclav Tyclav Amoclav Flucloxacillin Flubex
Cefixime Cef-3 Triocim Orcef Cefuroxime Kilbac Ceftriaxone Ceftron Cephalexin Cephradine
Cefaclor Cefpodoxime Cefepime Ceftazidime
Azithromycin Azithrocin Zimax Tridosil Zithrin Clarithromycin Erythromycin
Ciprofloxacin Ciprocin Levofloxacin Levoxin Moxifloxacin
Metronidazole Amodis Filmet Flagyl Neogyl Flamyd Doxycycline Doxicap Tetracycline
Nitrofurantoin Linezolid Clindamycin Meropenem Gentamicin Amikacin
Fluconazole Flugal Afun Itraconazole Ketoconazole Nizoral Clotrimazole Terbinafine
Albendazole Almex Mebendazole Ivermectin Acyclovir Oseltamivir
Fexofenadine Fexo Telfast Fenadin Cetirizine Alatrol Levocetirizine Loratadine Desloratadine
Deslor Bilastine Bilastin Rupatadine Rupadin Chlorpheniramine Histacin Avil
Montelukast Monas Montair Montene Odmon Salbutamol Ventolin Sultolin Levosalbutamol
Budesonide Formoterol Bexitrol Fluticasone Salmeterol Ipratropium Tiotropium Doxofylline
Theophylline Ambroxol Bromhexine Guaifenesin Dextromethorphan Dexpoten Mirakof Adovas
Prednisolone Deltasone Methylprednisolone Dexamethasone Hydrocortisone Betamethasone
Metformin Comet Gliclazide Diamicron Glimepiride Sitagliptin Sitagil Linagliptin Linatab
Vildagliptin Empagliflozin Dapagliflozin Insulin Mixtard Novorapid
Amlodipine Amdocal Camlodin Losartan Osartil Angilock Olmesartan Olmesan Bizoran
Telmisartan Valsartan Ramipril Enalapril Lisinopril Bisoprolol Bisocor Metoprolol Atenolol
Carvedilol Propranolol Indever Nebivolol Hydrochlorothiazide Furosemide Lasix Spironolactone
Atorvastatin Atova Rosuvastatin Rosutin Rosuva Simvastatin Fenofibrate
Aspirin Ecosprin Clopidogrel Anclog Clopid Warfarin Rivaroxaban Apixaban
Nitroglycerin Nidocard Isosorbide Trimetazidine Vastarel Ivabradine Digoxin
Levothyroxine Thyrox Carbimazole
Calcium Calbo Calbo-D Ostocal Aristocal Myocal Cholecalciferol D-Rise Ceevit Bicozin Filwel
Neuro-B Iron
Pregabalin Prelica Gabapentin Neugaba Sertraline Escitalopram Nexito Fluoxetine
Amitriptyline Tryptin Haloperidol Olanzapine Quetiapine Clonazepam Rivotril Diazepam Sedil
Alprazolam Bromazepam Lexotanil Midazolam Dormicum
Betahistine Cinnarizine Flunarizine Sumatriptan Carbamazepine Levetiracetam Phenytoin
Allopurinol Febuxostat Colchicine Methotrexate Hydroxychloroquine Tamsulosin Finasteride
Sildenafil Norethisterone Dydrogesterone Clomiphene Mupirocin Permethrin Scabo Calamine
Clobetasol Mometasone Tobramycin Olopatadine Timolol Latanoprost
""".split() + ["Ace Plus", "Napa Extend", "Napa One", "Napa Rapid", "Folic Acid", "Sodium Valproate", "Tranexamic Acid", "Fusidic Acid"]

# Known mishearings of short brands.
MISHEARS = {
    "cyclo": "Seclo", "ciclo": "Seclo", "sicklo": "Seclo", "seeklo": "Seclo", "siclo": "Seclo",
    "seklo": "Seclo", "ceklo": "Seclo", "siklo": "Seclo", "syclo": "Seclo", "sucklo": "Seclo",
    "psycho": "Seclo", "circle": "Seclo", "seeclo": "Seclo", "seaclo": "Seclo", "cclo": "Seclo",
    "secklo": "Seclo", "seklow": "Seclo", "cyclow": "Seclo",
    "faxo": "Fexo", "fekso": "Fexo", "fexxo": "Fexo", "fexso": "Fexo", "fexco": "Fexo",
    "pexo": "Fexo", "phexo": "Fexo", "fexoh": "Fexo", "fexoe": "Fexo", "faxoh": "Fexo",
    "napper": "Napa", "napha": "Napa", "knapper": "Napa", "nepa": "Napa", "nappa": "Napa",
    "napaa": "Napa", "naper": "Napa",
    "amodas": "Amodis", "amodes": "Amodis", "amodous": "Amodis", "amodest": "Amodis",
    "amodees": "Amodis", "amodys": "Amodis",
    "maxprow": "Maxpro", "maxproh": "Maxpro", "macspro": "Maxpro",
    "sergil": "Sergel", "surgel": "Sergel", "sergale": "Sergel",
    "pantonic": "Pantonix", "pantonyx": "Pantonix",
    "histasin": "Histacin", "histasine": "Histacin",
    "metaformin": "Metformin", "metforman": "Metformin",
    "acetaminophen": "Paracetamol", "amoxycillin": "Amoxicillin",
    "cefthree": "Cef-3", "sef3": "Cef-3", "sefthree": "Cef-3", "ceph3": "Cef-3",
    "neurobee": "Neuro-B", "calbodee": "Calbo-D", "deerise": "D-Rise",
    "losec": "Losectil", "lowsec": "Losectil",
}

FILLER = {
    "tablet", "tablets", "tab", "tabs", "capsule", "capsules", "cap", "caps", "syrup", "syr",
    "suspension", "susp", "injection", "inj", "drop", "drops", "cream", "ointment", "gel",
    "inhaler", "sachet", "suppository", "medicine", "drug", "brand", "generic", "please",
    "give", "add", "search", "find", "write", "prescribe", "the", "a", "an", "of", "for",
    "mg", "ml", "mcg", "gm", "gram", "grams", "milligram", "milligrams", "milligramme",
    "milligrams", "iu", "unit", "units", "and", "with", "take", "daily", "once", "twice",
    "thrice", "day", "days", "after", "before", "meal", "meals", "food", "morning", "night",
    "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
    "twenty", "thirty", "forty", "fifty", "hundred", "thousand",
}
NUMBER_WORDS = {
    "one": "1", "two": "2", "three": "3", "four": "4", "five": "5", "six": "6",
    "seven": "7", "eight": "8", "nine": "9", "ten": "10",
}
LETTER_WORDS = {"bee": "b", "dee": "d", "see": "c", "sea": "c", "cee": "c", "ee": "e", "kay": "k", "em": "m", "en": "n", "es": "s", "tee": "t", "vee": "v", "ex": "x"}


def norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", (s or "").lower())


def sound(s: str) -> str:
    """Spelling-tolerant key for spoken drug names (ceph ≈ cef, ph ≈ f, x ≈ ks)."""
    n = norm(s)
    for a, b in (
        ("ough", "uf"), ("ph", "f"), ("ck", "k"), ("sch", "sk"), ("sh", "s"), ("ch", "k"), ("th", "t"),
        ("gh", "g"), ("kn", "n"), ("ps", "s"), ("x", "ks"), ("qu", "k"), ("q", "k"),
        ("ce", "se"), ("ci", "si"), ("cy", "si"), ("c", "k"), ("z", "s"), ("y", "i"),
        ("w", "v"), ("ee", "i"), ("ea", "i"), ("oo", "u"), ("ou", "u"), ("ai", "e"),
        ("ae", "e"), ("ei", "e"), ("ie", "i"), ("oa", "o"),
    ):
        n = n.replace(a, b)
    n = re.sub(r"(.)\1+", r"\1", n)
    if len(n) > 4 and n.endswith("e"):
        n = n[:-1]
    return n


def skeleton(key: str) -> str:
    if not key:
        return ""
    head = "a" if key[0] in "aeiou" else key[0]
    return head + re.sub(r"[aeiouh]", "", key[1:])


def _ratio(a: str, b: str) -> float:
    return difflib.SequenceMatcher(None, a, b, autojunk=False).ratio()


class MedicineIndex:
    def __init__(self) -> None:
        self.entries: dict[str, dict[str, Any]] = {}
        self.by_skel: dict[str, list[str]] = {}
        self.by_head: dict[str, list[str]] = {}
        self._load()

    def _add(self, name: str, prior: float) -> None:
        k = norm(name)
        if len(k) < 3:
            return
        cur = self.entries.get(k)
        if cur:
            cur["prior"] = max(cur["prior"], prior)
            return
        key = sound(name)
        self.entries[k] = {"name": name, "key": key, "skel": skeleton(key), "prior": prior}

    def _load(self) -> None:
        path = Path(__file__).resolve().parent / "data" / "drug_catalog.json"
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            data = {}
        brands = data.get("medicineBrands") or [[b, 1] for b in data.get("brands") or []]
        generics = data.get("medicineGenerics") or [[g, 1] for g in data.get("generics") or []]
        for name, w in brands:
            self._add(str(name), min(0.06, 0.012 * math.log1p(max(0, float(w)))))
        for name, w in generics:
            self._add(str(name), min(0.09, 0.014 * math.log1p(max(0, float(w)))))
        if not self.entries:
            for name in COMMON:
                self._add(name, 0.12)
        for name in COMMON:
            e = self.entries.get(norm(name))
            if e:
                e["prior"] = 0.12
                if e["name"].lower() == name.lower():
                    e["name"] = name
        self.common_by_key: dict[str, str] = {}
        for k, e in self.entries.items():
            if e["prior"] >= 0.12:
                self.common_by_key.setdefault(e["key"], e["name"])
            self.by_skel.setdefault(e["skel"][:2], []).append(k)
            self.by_head.setdefault(e["key"][:2], []).append(k)

    def exact(self, text: str) -> Optional[str]:
        k = norm(text)
        if k in MISHEARS and norm(MISHEARS[k]) in self.entries:
            return self.entries[norm(MISHEARS[k])]["name"]
        e = self.entries.get(k)
        if not e:
            return None
        # A rare spelling variant ("Domperidon") yields to the common name that sounds the same.
        if e["prior"] < 0.03:
            twin = self.common_by_key.get(e["key"])
            if twin:
                return twin
        return e["name"]

    def candidates(self, text: str, limit: int = 8) -> list[tuple[str, float]]:
        k = norm(text)
        if len(k) < 3:
            return []
        key = sound(text)
        sk = skeleton(key)
        pool: set[str] = set(self.by_skel.get(sk[:2], []))
        pool.update(self.by_head.get(key[:2], []))
        # A dropped or added leading vowel is common ("Ngeluk" ≈ Angilock).
        if key[:1] not in "aeiou":
            pool.update(self.by_skel.get(("a" + sk)[:2], []))
        else:
            pool.update(self.by_skel.get(sk[1:3], []))
        for name in COMMON:
            nk = norm(name)
            if nk in self.entries:
                pool.add(nk)
        scored: list[tuple[str, float]] = []
        for nk in pool:
            e = self.entries[nk]
            ek = e["key"]
            if abs(len(ek) - len(key)) > 4:
                continue
            r1 = _ratio(key, ek)
            if r1 < 0.5:
                continue
            r2 = _ratio(sk, e["skel"])
            sim = 0.65 * r1 + 0.35 * r2
            if nk == k:
                sim = 1.0
            scored.append((e["name"], round(sim + e["prior"], 4)))
        scored.sort(key=lambda x: -x[1])
        return scored[:limit]


INDEX = MedicineIndex()


_FORM_WORDS = ("tablet", "tablets", "capsule", "capsules", "syrup", "suspension", "injection", "milligram", "milligrams")


def _fuzzy_filler(word: str) -> bool:
    w = norm(word)
    if len(w) < 5 or w in FILLER or w in INDEX.entries:
        return False
    return any(_ratio(w, f) >= 0.75 for f in _FORM_WORDS)


def split_phrase(text: str) -> list[str]:
    """Candidate spoken names inside one utterance, longest first."""
    t = re.sub(r"[^\w\s\-]", " ", text or "")
    t = re.sub(r"(\d)(mg|ml|mcg|gm|g)\b", r"\1 \2", t, flags=re.I)
    words = [w for w in t.split() if w.strip("-")]
    words = [w for w in words if not _fuzzy_filler(w)]
    out: list[str] = []

    def push(ws: list[str]) -> None:
        s = " ".join(ws).strip()
        if s and s not in out and len(norm(s)) >= 3:
            out.append(s)

    # Whole utterance with spoken letters/digits folded in ("Cef three", "Neuro bee").
    folded = [NUMBER_WORDS.get(w.lower(), LETTER_WORDS.get(w.lower(), w)) for w in words]
    core_folded = [w for w in folded if w.lower() not in FILLER]
    for n in (3, 2):
        for i in range(0, max(0, len(core_folded) - n + 1)):
            push(core_folded[i : i + n])
    core = [w for w in words if w.lower() not in FILLER and not re.fullmatch(r"[\d.]+", w)]
    for n in (3, 2, 1):
        for i in range(0, max(0, len(core) - n + 1)):
            push(core[i : i + n])
    if not out and words:
        push(words)
    return out


def shortlist(text: str) -> tuple[str, Optional[str], list[tuple[str, float]]]:
    phrases = split_phrase(text)
    if not phrases:
        return "", None, []
    for p in phrases:
        hit = INDEX.exact(p)
        if hit:
            # A lone short word inside a longer phrase should not win outright.
            if " " in p or p == max(phrases, key=lambda x: (len(x.split()), len(x))) or len(phrases) == 1:
                return p, hit, [(hit, 1.2)]
    best_p, best = phrases[0], []
    merged: dict[str, float] = {}
    longest = max(len(norm(p)) for p in phrases)
    whole = max(phrases, key=lambda x: len(norm(x)))
    whole_cands = INDEX.candidates(whole, 1)
    # Whisper often splits one long name in two ("Razia Vestadin"); when the
    # joined words fit a medicine, a lone fragment should not win.
    weight = 0.4 if " " in whole and whole_cands and whole_cands[0][1] >= 0.75 else 0.15
    for p in phrases:
        cands = INDEX.candidates(p)
        if not cands:
            continue
        coverage = len(norm(p)) / max(1, longest)
        penalty = (1 - coverage) * (0.15 if INDEX.exact(p) else weight)
        adj = [(n, round(s - penalty, 4)) for n, s in cands]
        if not best or adj[0][1] > best[0][1]:
            best_p, best = p, adj
        for n, s in adj:
            merged[n] = max(merged.get(n, 0), s)
    if weight > 0.15 and best_p == whole:
        joined = {n for n, _ in INDEX.candidates(whole)}
        merged = {n: s for n, s in merged.items() if n in joined}
    ranked = sorted(merged.items(), key=lambda x: -x[1])[:8]
    if ranked:
        top = INDEX.exact(best_p)
        if top and ranked[0][0] == top:
            return best_p, top, ranked
    return best_p, None, ranked


def _ollama(path: str, body: Optional[dict] = None, timeout: float = OLLAMA_TIMEOUT) -> dict:
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(
        OLLAMA_URL + path, data=data, headers={"Content-Type": "application/json"},
        method="POST" if data is not None else "GET",
    )
    with urllib.request.urlopen(req, timeout=timeout) as res:
        return json.loads(res.read().decode("utf-8"))


_model_name: Optional[str] = None


def ollama_model() -> Optional[str]:
    global _model_name
    if LLM_DISABLED:
        return None
    if _model_name:
        return _model_name
    try:
        names = [str(m.get("name") or "") for m in _ollama("/api/tags", timeout=2).get("models") or []]
    except Exception:  # noqa: BLE001
        return None
    names = [n for n in names if n]
    if not names:
        return None
    _model_name = (
        OLLAMA_MODEL if OLLAMA_MODEL in names
        else next((n for n in names if "qwen" in n), names[0])
    )
    return _model_name


def warm_ollama() -> None:
    import time

    if LLM_DISABLED:
        return
    model = ollama_model()
    # Ollama often starts alongside the sidecar.
    for _ in range(15):
        if model:
            break
        time.sleep(2)
        model = ollama_model()
    if not model:
        return
    try:
        _ollama("/api/generate", {"model": model, "prompt": "", "keep_alive": "60m"}, timeout=60)
    except Exception:  # noqa: BLE001
        pass


def _ask(system: str, user: str, num_predict: int = 24) -> Optional[str]:
    global _model_name
    model = ollama_model()
    if not model:
        return None
    try:
        res = _ollama("/api/chat", {
            "model": model,
            "stream": False,
            "keep_alive": "60m",
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "options": {"temperature": 0.0, "num_predict": num_predict},
        })
    except Exception as ex:  # noqa: BLE001
        print(f"[clinical-os-stt] ollama failed: {ex}", flush=True)
        _model_name = None
        return None
    out = str((res.get("message") or {}).get("content") or "")
    out = re.sub(r"<think>.*?</think>", "", out, flags=re.S).strip()
    return out


def interpret(text: str, use_llm: bool = True) -> dict[str, Any]:
    raw = (text or "").strip()
    phrase, exact, cands = shortlist(raw)
    if not phrase:
        return {"text": raw, "llm": False, "candidates": []}

    if not use_llm:
        return {"text": _fallback(phrase, exact, cands), "llm": False, "candidates": [c for c, _ in cands]}

    if exact:
        # Confirm with Ollama; the formulary spelling stays authoritative.
        reply = _ask(
            "You check a medicine name heard by speech recognition in a Bangladeshi clinic. "
            "Reply with only the medicine name from the formulary entry given.",
            f"Heard: {raw[:160]}\nFormulary entry: {exact}",
        )
        return {"text": exact, "llm": reply is not None, "candidates": [exact]}

    # Let Ollama propose a spelling, then snap that proposal onto the formulary.
    guess = _ask(
        "You correct medicine names misheard by speech recognition in a Bangladeshi clinic. "
        "Write the single most likely brand or generic medicine name. "
        "No strength, no dose, no explanation.",
        f"Heard: {phrase[:120]}",
    )
    if guess is None:
        return {"text": _fallback(phrase, exact, cands), "llm": False, "candidates": [c for c, _ in cands]}

    guess = guess.splitlines()[0].strip(" \"'`.*") if guess else ""
    pool = dict(cands)
    if guess and len(guess) <= 40:
        gk = sound(guess)
        pk = sound(phrase)
        # Only trust a guess that still sounds like what was heard.
        if _ratio(gk, pk) >= 0.6:
            for n, s in INDEX.candidates(guess, 4):
                e = INDEX.entries[norm(n)]
                heard = 0.65 * _ratio(pk, e["key"]) + 0.35 * _ratio(skeleton(pk), e["skel"])
                if heard >= 0.55:
                    pool[n] = max(pool.get(n, 0), round(heard + e["prior"] + 0.04, 4))
    ranked = sorted(pool.items(), key=lambda x: -x[1])[:8]
    if not ranked or ranked[0][1] < 0.72:
        return {"text": _clean(phrase), "llm": True, "candidates": [c for c, _ in ranked]}

    close = [c for c in ranked if c[1] >= ranked[0][1] - 0.08][:5]
    choice = close[0][0]
    if len(close) > 1:
        listing = "\n".join(
            f"{i + 1}. {n}" + (" (commonly prescribed)" if INDEX.entries[norm(n)]["prior"] >= 0.12 else "")
            for i, (n, _) in enumerate(close)
        )
        pick = _ask(
            "A Bangladeshi doctor spoke a medicine name and speech recognition misheard it. "
            "Choose the candidate that sounds most like what was heard. "
            "When two sound equally close, prefer the commonly prescribed one. "
            "Reply with only the candidate number.",
            f"Heard: {phrase[:120]}\nCandidates:\n{listing}",
            num_predict=8,
        )
        m = re.search(r"\d+", pick or "")
        if m and 1 <= int(m.group()) <= len(close):
            choice = close[int(m.group()) - 1][0]
    return {"text": choice, "llm": True, "candidates": [c for c, _ in ranked]}


def _clean(s: str) -> str:
    return re.sub(r"\s{2,}", " ", s).strip(" .,;:!?")


def _fallback(phrase: str, exact: Optional[str], cands: list[tuple[str, float]]) -> str:
    if exact:
        return exact
    if cands and cands[0][1] >= 0.72:
        return cands[0][0]
    return _clean(phrase)
