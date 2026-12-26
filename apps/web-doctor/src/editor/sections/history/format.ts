import type { RxContentV2 } from "../../content";
import { fieldsOf } from "../shared/fields.ts";
import { dateDmy, durShort, note, type PadGroup, type PadLine } from "../shared/padFormat.ts";
import { sectionFormLines } from "../specialties/forms/index.ts";
import { HX_SUBTYPES, historyDef } from "./meta.ts";

/** Stored with a drug history line for lookups; not printed (the label is the medicine). */
const HIDDEN_FIELDS = new Set(["generic", "medicineId", "brand", "form", "strength"]);

function fieldText(subType: string, key: string, raw: string): string {
  const def = fieldsOf(historyDef, subType).find((f) => f.key === key);
  if (!def) return raw;
  if (def.kind === "duration") return durShort(raw);
  if (def.kind === "date") return dateDmy(raw);
  if (def.kind === "boolean") return raw === "false" ? "stopped" : "";
  if (def.kind === "flag") return "";
  // A picked option reads in lower case ("controlled"); typed text stays as typed ("DMCH").
  const opt = def.options?.find((o) => o.value === raw);
  return opt ? opt.label.toLowerCase() : raw;
}

/** One group per sub-type: "HTN, uncontrolled, 6 y", "DM: absent" (FEATURE_PLAN §5.3). */
export function formatHistory(c: RxContentV2, today: string): PadGroup[] {
  // Specialty history (gynae) first, one group per part: "Menstrual", "Obstetric".
  const groups: PadGroup[] = sectionFormLines("hx", c, today).map((l) => ({ label: l.title, lines: [{ index: l.index, text: l.text.charAt(0).toUpperCase() + l.text.slice(1) }] }));
  for (const sub of HX_SUBTYPES) {
    const lines: PadLine[] = [];
    c.hx.forEach((it, index) => {
      if (it.subType !== sub.key) return;
      const ordered = fieldsOf(historyDef, sub.key)
        .filter((f) => f.key !== "note")
        .map((f) => f.key);
      const extra = Object.keys(it.fields).filter((k) => !ordered.includes(k) && !HIDDEN_FIELDS.has(k));
      const values = [...ordered, ...extra]
        .map((k) => (it.fields[k] ? fieldText(sub.key, k, it.fields[k]) : ""))
        .filter(Boolean);
      // Investigation history reads "HbA1c 8.2 %, 10/08/2026", like Investigation reports.
      let text: string;
      if (sub.key === "investigation") {
        const result = [it.fields.result, it.fields.unit].filter(Boolean).join(" ");
        text = [[it.label, result].filter(Boolean).join(" "), dateDmy(it.fields.date)].filter(Boolean).join(", ");
      } else if (sub.key === "medical" && it.fields.status === "absent") {
        // "DM: absent", as DigitalRx writes a negative history.
        text = `${it.label}: absent`;
      } else {
        text = [it.label, ...values].join(", ");
      }
      const flag = it.fields.flag as "H" | "L" | "N" | undefined;
      lines.push({
        index,
        text,
        sub: note(it.note),
        aside: flag ? { text: flag, tone: flag === "N" ? "ok" : "danger" } : undefined,
      });
    });
    if (lines.length) groups.push({ label: sub.label, lines });
  }
  return groups;
}
