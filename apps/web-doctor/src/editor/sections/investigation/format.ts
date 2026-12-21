import type { RxContentV2 } from "../../content";
import { dateDmy, note, type PadGroup, type PadLine } from "../shared/padFormat";
import { placed } from "../shared/place";

/** Reports first ("HbA1c 7.4 %, 12/12/2026" + flag), then advised tests (FEATURE_PLAN §5.8). */
export function formatInvestigation(c: RxContentV2): PadGroup[] {
  const reports: PadLine[] = [];
  const advised: PadLine[] = [];
  c.inv.forEach((it, index) => {
    if (it.mode === "report") {
      const result = [it.value, it.unit].filter(Boolean).join(" ");
      reports.push({
        index,
        text: [[placed(it), result].filter(Boolean).join(" "), dateDmy(it.date)].filter(Boolean).join(", "),
        sub: note(it.note),
        aside: it.flag ? { text: it.flag, tone: it.flag === "N" ? "ok" : "danger" } : undefined,
      });
    } else {
      advised.push({ index, text: placed(it), sub: note(it.note) });
    }
  });
  const groups: PadGroup[] = [];
  if (reports.length) groups.push({ label: "Reports", lines: reports });
  if (advised.length) groups.push({ label: "Advised", lines: advised });
  return groups;
}
