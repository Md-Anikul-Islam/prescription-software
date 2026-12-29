import type { DietItem, RxContentV2 } from "../../content";
import { note, toBnDigits, type PadGroup } from "../shared/padFormat.ts";
import { sectionFormLines } from "../specialties/forms/index.ts";
import { DIET_UNITS, MEALS, mealTime, type Meal } from "./model.ts";

const isBn = (s: string) => /[\u0980-\u09ff]/.test(s);

/** "2 piece", "১ কাপ" */
export function dietAmount(it: DietItem, bn = false): string {
  const u = DIET_UNITS.find((x) => x.value === it.unit);
  const amount = it.amount ?? "";
  const unit = u ? (bn ? u.labelBn : u.label) : it.unit ?? "";
  return [bn ? toBnDigits(amount) : amount, !bn && u && Number(amount) > 1 && !["g", "ml"].includes(u.value) ? (unit === "glass" ? "glasses" : `${unit}s`) : unit].filter(Boolean).join(" ");
}

/** "08:00" → "8:00 AM" */
export function clock(time: string | undefined): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time ?? "");
  if (!m) return time ?? "";
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}

/** "সকাল ৮:০০" */
export function clockBn(time: string | undefined): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time ?? "");
  if (!m) return time ?? "";
  const h = Number(m[1]);
  const part = h < 4 ? "রাত" : h < 6 ? "ভোর" : h < 12 ? "সকাল" : h < 15 ? "দুপুর" : h < 18 ? "বিকাল" : h < 20 ? "সন্ধ্যা" : "রাত";
  return `${part} ${toBnDigits(`${h % 12 || 12}:${m[2]}`)}`;
}

/** Meals with something in them, by their time (a meal without one keeps its usual place). */
export function dietMeals(c: Pick<RxContentV2, "diet">): { meal: Meal; time: string; items: { it: DietItem; index: number }[] }[] {
  const all = c.diet.map((it, index) => ({ it, index }));
  return MEALS.map((meal) => ({ meal, time: mealTime(c, meal.key), items: all.filter((x) => x.it.meal === meal.key) }))
    .filter((m) => m.items.length)
    .sort((a, b) => a.time.localeCompare(b.time));
}

/** "Ruti (whole wheat), 2 pieces" */
export function dietText(it: DietItem, bn = false): string {
  const name = bn ? it.labelBn || it.label : it.label;
  return [name, dietAmount(it, bn && isBn(name))].filter(Boolean).join(bn ? " " : ", ");
}

/** The goals, then one group per meal in the order of the day. */
export function formatDiet(c: RxContentV2, today: string): PadGroup[] {
  const goals = sectionFormLines("diet", c, today).map((l) => ({ index: l.index, text: l.text }));
  return [
    ...(goals.length ? [{ lines: goals }] : []),
    ...dietMeals(c).map((m) => ({ label: [m.meal.label, clock(m.time)].filter(Boolean).join(", "), lines: m.items.map(({ it, index }) => ({ index, text: dietText(it), sub: note(it.note) })) })),
  ];
}
