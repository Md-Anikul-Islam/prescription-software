"""Offline smoke: formulary lexicon repairs common spoken mishears."""
from __future__ import annotations

from clinical_lexicon import catalog_stats, repair_clinical

print("STATS", catalog_stats())
cases = {
    "faxo": "Fexo",
    "cyclo": "Seclo",
    "napper": "Napa",
    "amodis": "Amodis",
    "napa extra": "Napa Extra",
    "metaformin": "Metformin",
    "histasin": "Histacin",
}
failed: list[str] = []
for src, want in cases.items():
    got = repair_clinical(src)
    ok = want.lower() in got.lower()
    print(("OK" if ok else "FAIL"), repr(src), "=>", repr(got), "(want", want + ")")
    if not ok:
        failed.append(src)
if failed:
    raise SystemExit("repair failed: " + ", ".join(failed))
print("PASS offline lexicon")
