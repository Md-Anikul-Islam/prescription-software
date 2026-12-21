import { dateDmy, daysBetween, parseIsoDate } from "../../shared/padFormat.ts";

/** Naegele's rule: EDD = LMP + 280 days. LMP must be yyyy-mm-dd. */
export function eddFromLmp(lmpIso: string): string {
  const d = parseIsoDate(lmpIso);
  if (!d) return "";
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 280);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
}

/** Gestational age on `todayIso` as "12 w 3 d", or "" when LMP isn't a date or is in the future. */
export function gestationalAge(lmpIso: string, todayIso: string): string {
  const days = daysBetween(lmpIso, todayIso);
  if (days == null || days < 0 || days > 300) return "";
  return `${Math.floor(days / 7)} w ${days % 7} d`;
}

export function eddLine(lmpIso: string, todayIso: string): string {
  const edd = eddFromLmp(lmpIso);
  if (!edd) return "";
  const ga = gestationalAge(lmpIso, todayIso);
  return `EDD ${dateDmy(edd)}${ga ? `, GA ${ga}` : ""}`;
}
