/**
 * A patient's chart as one list of what happened, newest day first. Pure, so
 * the rules are tested without the page.
 */

import type { ChartFollowUp, ChartPrescription, ChartVisit, PatientChart } from "../api/client";
import type { InvItem, RxContentV2 } from "../editor/content";

export type LabRow = {
  id: string;
  at: string;
  name: string;
  value: string;
  unit: string;
  flag: "high" | "low" | "critical" | "";
  note: string;
  /** Written in a prescription's Investigation section, not entered as a lab result. */
  fromPrescription: boolean;
};

export type Entry =
  | { kind: "rx"; id: string; at: string; rx: ChartPrescription; followUp: ChartFollowUp | null }
  | { kind: "visit"; id: string; at: string; visit: ChartVisit }
  | { kind: "labs"; id: string; at: string; labs: LabRow[] }
  | { kind: "registered"; id: string; at: string };

export type Filter = "all" | "rx" | "labs" | "visit";

const pad = (n: number) => String(n).padStart(2, "0");

/** The local calendar day (yyyy-mm-dd) of a timestamp. A plain day is returned as it is. */
export function dayOf(at: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(at)) return at;
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? "" : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function labFlag(raw: string | null | undefined): LabRow["flag"] {
  const f = (raw || "").trim().toLowerCase();
  if (f === "h" || f === "high") return "high";
  if (f === "l" || f === "low") return "low";
  return f === "critical" ? "critical" : "";
}

/** Lab results entered on their own and the reports written in prescriptions, newest first. */
export function labRows(chart: Pick<PatientChart, "labs" | "prescriptions">): LabRow[] {
  const own = chart.labs.map(
    (l): LabRow => ({ id: l.id, at: l.observedAt, name: l.name, value: l.value, unit: l.unit || "", flag: labFlag(l.flag), note: l.notes || "", fromPrescription: false }),
  );
  const reported = chart.prescriptions.flatMap((rx) =>
    ((rx.content?.inv as InvItem[] | undefined) ?? [])
      .filter((i) => i.mode === "report" && i.value?.trim())
      .map(
        (i, n): LabRow => ({
          id: `${rx.id}-${n}`,
          at: i.date || rx.authoredOn,
          name: i.label,
          value: i.value!.trim(),
          unit: i.unit || "",
          flag: labFlag(i.flag),
          note: i.note || "",
          fromPrescription: true,
        }),
      ),
  );
  return [...own, ...reported].sort((a, b) => dayOf(b.at).localeCompare(dayOf(a.at)));
}

/** Days with their entries, newest day first; in a day the newest first, plain-day lab results last. */
export function timeline(chart: PatientChart, filter: Filter = "all"): Array<{ day: string; entries: Entry[] }> {
  const entries: Entry[] = [];
  if (filter === "all" || filter === "rx") {
    for (const rx of chart.prescriptions) {
      entries.push({ kind: "rx", id: rx.id, at: rx.authoredOn, rx, followUp: chart.followUps.find((f) => f.prescriptionId === rx.id) ?? null });
    }
  }
  if (filter === "all" || filter === "visit") {
    for (const visit of chart.visits) entries.push({ kind: "visit", id: visit.id, at: visit.at, visit });
  }
  if (filter === "all" || filter === "labs") {
    const byDay = new Map<string, LabRow[]>();
    for (const l of labRows(chart)) byDay.set(dayOf(l.at), [...(byDay.get(dayOf(l.at)) ?? []), l]);
    for (const [day, labs] of byDay) entries.push({ kind: "labs", id: `labs-${day}`, at: day, labs });
  }
  if (filter === "all" && chart.registeredAt) entries.push({ kind: "registered", id: "registered", at: chart.registeredAt });

  const days = new Map<string, Entry[]>();
  for (const e of entries) days.set(dayOf(e.at), [...(days.get(dayOf(e.at)) ?? []), e]);
  const time = (e: Entry) => (e.kind === "labs" ? 0 : Date.parse(e.at) || 0);
  return [...days]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([day, list]) => ({ day, entries: list.sort((a, b) => time(b) - time(a)) }));
}

/** Labels for vitals from the desk (tempC, weightKg) and from a prescription (temp in °F, weight). */
const VITAL_LABELS: Array<[key: string, label: string, unit: string]> = [
  ["bp", "BP", "mmHg"],
  ["pulse", "Pulse", "/min"],
  ["temp", "Temp", "°F"],
  ["tempC", "Temp", "°C"],
  ["spo2", "SpO₂", "%"],
  ["rr", "Resp. rate", "/min"],
  ["rbs", "RBS", "mmol/L"],
  ["weight", "Weight", "kg"],
  ["weightKg", "Weight", "kg"],
  ["height", "Height", "cm"],
  ["heightCm", "Height", "cm"],
  ["bmi", "BMI", "kg/m²"],
];

export type VitalRow = { key: string; label: string; value: string };

export function vitalRows(vitals: Record<string, unknown> | null | undefined): VitalRow[] {
  if (!vitals) return [];
  return VITAL_LABELS.flatMap(([key, label, unit]) => {
    const v = vitals[key];
    const text = v == null ? "" : String(v).trim();
    return text ? [{ key, label, value: `${text} ${unit}` }] : [];
  });
}

/** The newest set of vitals, from a serial or a prescription. */
export function lastVitals(chart: Pick<PatientChart, "visits" | "prescriptions">): { at: string; rows: VitalRow[] } | null {
  const sets = [
    ...chart.visits.map((v) => ({ at: v.at, rows: vitalRows(v.vitals) })),
    ...chart.prescriptions.map((rx) => ({ at: rx.authoredOn, rows: vitalRows((rx.content as Partial<RxContentV2> | undefined)?.oe?.vitals) })),
  ].filter((s) => s.rows.length);
  return sets.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0] ?? null;
}

/** The next booked follow-up from today on. */
export function nextFollowUp(followUps: ChartFollowUp[], today: string): ChartFollowUp | null {
  return followUps.filter((f) => OPEN.includes(f.status) && f.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
}

/** Appointment statuses that still expect the patient (the API also sends the old "booked"). */
const OPEN = ["confirmed", "room_in", "booked"];

/** What became of a follow-up. A later visit completes it; past and still open means no visit since. */
export function followUpState(f: ChartFollowUp, today: string): { text: string; late: boolean } {
  if (f.status === "cancelled") return { text: "cancelled", late: false };
  if (f.status === "completed" || f.status === "followup" || f.status === "done") return { text: "seen again", late: false };
  if (f.status === "no_show" || f.date < today) return { text: "not seen since", late: true };
  return { text: f.status === "room_in" ? "with the doctor" : "booked", late: false };
}

/** "a, b ,, c" → ["a", "b", "c"], without repeats. */
export function splitList(s: string): string[] {
  const seen = new Set<string>();
  return s
    .split(/[,\n]/)
    .map((x) => x.trim())
    .filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()));
}
