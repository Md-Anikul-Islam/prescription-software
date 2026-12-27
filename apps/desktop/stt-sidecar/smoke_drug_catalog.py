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

from medicine_interpret import interpret  # noqa: E402

for src, want in {
    "Tablet Napa 500 mg.": "Napa",
    "Sergel.": "Sergel",
    "Naprosyn": "Naprosyn",
    "Cef three": "Cef-3",
    "Neuro B": "Neuro-B",
    "Ossertil": "Osartil",
    "ciclo": "Seclo",
}.items():
    got = interpret(src, use_llm=False)["text"]
    ok = got.lower() == want.lower()
    print(("OK" if ok else "FAIL"), repr(src), "=>", repr(got), "(want", want + ")")
    if not ok:
        failed.append(src)
if failed:
    raise SystemExit("interpret failed: " + ", ".join(failed))
print("PASS offline lexicon")
