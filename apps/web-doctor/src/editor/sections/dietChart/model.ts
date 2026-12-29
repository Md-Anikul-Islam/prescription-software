import type { DietItem, RxContentV2 } from "../../content";
import { countForms } from "../specialties/forms/index.ts";

export type { DietItem };

export type Meal = { key: string; label: string; labelBn: string; time: string };

/** The day in order. Times are where a chart starts; the doctor changes them per meal. */
export const MEALS: readonly Meal[] = [
  { key: "early", label: "Early morning", labelBn: "ভোরে", time: "06:30" },
  { key: "breakfast", label: "Breakfast", labelBn: "সকালের নাস্তা", time: "08:00" },
  { key: "midmorning", label: "Mid-morning", labelBn: "মধ্য সকাল", time: "11:00" },
  { key: "lunch", label: "Lunch", labelBn: "দুপুরের খাবার", time: "13:30" },
  { key: "afternoon", label: "Afternoon", labelBn: "বিকালের নাস্তা", time: "17:00" },
  { key: "dinner", label: "Dinner", labelBn: "রাতের খাবার", time: "20:30" },
  { key: "bedtime", label: "Bedtime", labelBn: "ঘুমানোর আগে", time: "22:00" },
];

export const mealOf = (key: string): Meal => MEALS.find((m) => m.key === key) ?? MEALS[1];

export const DIET_UNITS: readonly { value: string; label: string; labelBn: string }[] = [
  { value: "piece", label: "piece", labelBn: "টি" },
  { value: "cup", label: "cup", labelBn: "কাপ" },
  { value: "bowl", label: "bowl", labelBn: "বাটি" },
  { value: "glass", label: "glass", labelBn: "গ্লাস" },
  { value: "slice", label: "slice", labelBn: "স্লাইস" },
  { value: "tbsp", label: "table spoon", labelBn: "টেবিল চামচ" },
  { value: "tsp", label: "tea spoon", labelBn: "চা চামচ" },
  { value: "g", label: "g", labelBn: "গ্রাম" },
  { value: "ml", label: "ml", labelBn: "মিলি" },
];

export const DIET_AMOUNTS = ["¼", "½", "¾", "1", "1½", "2", "2½", "3", "4", "5", "6", "8", "10"];

/** One food of one meal; the time is the meal's. */
export function newDietItem(meal: string, time: string, food: { label: string; labelBn?: string; amount?: string; unit?: string }): DietItem {
  const { label, labelBn, amount, unit } = food;
  return { label: label.trim(), ...(labelBn ? { labelBn } : {}), meal, time, ...(amount ? { amount } : {}), ...(unit ? { unit } : {}) };
}

export const mealTime = (c: Pick<RxContentV2, "diet">, meal: string): string => c.diet.find((d) => d.meal === meal)?.time ?? mealOf(meal).time;

/** The chart's foods, and its goals as one item. */
export const countDiet = (c: RxContentV2): number => c.diet.length + countForms("diet", c);
