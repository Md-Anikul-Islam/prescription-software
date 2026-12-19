import { RX_TIMING } from "./meta.ts";

/**
 * When to take a medicine. A line can have several ("after_food,bedtime"),
 * stored in its one `timing` text; free text from older lines is kept as is.
 */

/** One of these at a time: "after food" and "before food" cannot both be followed. */
const FOOD = new Set(["after_food", "before_food", "with_food", "empty_stomach"]);
export const isFood = (value: string) => FOOD.has(value);

export const splitTimings = (timing: string): string[] =>
  timing
    .split(",")
    .map((s) => s.trim())
    .filter((s, i, all) => s && all.indexOf(s) === i);

/** Adds a When, or takes it off when it is there. A food choice replaces the other food choice. */
export function toggleTiming(timing: string, value: string): string {
  const now = splitTimings(timing);
  if (now.includes(value)) return now.filter((t) => t !== value).join(",");
  if (!isFood(value)) return [...now, value].join(",");
  const at = now.findIndex(isFood);
  return (at < 0 ? [value, ...now] : now.map((t, i) => (i === at ? value : t))).join(",");
}

export const timingLabelBn = (value: string): string => RX_TIMING.find((o) => o.value === value)?.labelBn ?? value;

/** "খাবার পরে, ঘুমানোর আগে" */
export const timingBn = (timing: string): string => splitTimings(timing).map(timingLabelBn).join(", ");

/** From the words an older prescription stored, in Bangla or English, back to values. */
export const timingFromWords = (words: string): string =>
  splitTimings(words)
    .map((w) => RX_TIMING.find((t) => t.labelBn === w || t.label === w)?.value ?? w)
    .join(",");
