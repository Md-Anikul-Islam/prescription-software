import type { DietItem } from "../../content";
import type { Suggestion } from "../shared/recentTerms";
import { mealOf, newDietItem } from "./model.ts";

/** A food with its usual serving, filled in when it is picked. */
export type Food = Suggestion & { amount?: string; unit?: string; meals: string };

const f = (label: string, labelBn: string, amount: string, unit: string, meals: string): Food => ({ label, labelBn, amount, unit, meals });

/**
 * Everyday foods of Bangladesh, by the meals they are offered first in:
 * e early morning, b breakfast, m mid-morning, l lunch, a afternoon, d dinner, n bedtime.
 */
export const FOODS: readonly Food[] = [
  f("Water", "পানি", "1", "glass", "emn"),
  f("Warm water", "কুসুম গরম পানি", "1", "glass", "e"),
  f("Isabgol husk in water", "ইসবগুলের ভুসি", "2", "tsp", "en"),
  f("Ruti (whole wheat)", "আটার রুটি", "2", "piece", "bd"),
  f("Brown bread", "লাল আটার পাউরুটি", "2", "slice", "ba"),
  f("Oats", "ওটস", "½", "cup", "ba"),
  f("Suji (semolina)", "সুজি", "½", "cup", "b"),
  f("Flattened rice (chira)", "চিড়া", "½", "cup", "ba"),
  f("Boiled egg", "সিদ্ধ ডিম", "1", "piece", "b"),
  f("Egg white", "ডিমের সাদা অংশ", "1", "piece", "b"),
  f("Mixed vegetables", "মিশ্র সবজি", "1", "cup", "bld"),
  f("Tea without sugar", "চিনি ছাড়া চা", "1", "cup", "ba"),
  f("Guava", "পেয়ারা", "1", "piece", "ma"),
  f("Apple", "আপেল", "1", "piece", "ma"),
  f("Orange", "কমলা", "1", "piece", "ma"),
  f("Banana", "কলা", "1", "piece", "ma"),
  f("Papaya", "পেঁপে", "1", "cup", "ma"),
  f("Cucumber", "শসা", "1", "piece", "mla"),
  f("Rice", "ভাত", "1½", "cup", "ld"),
  f("Brown rice", "লাল চালের ভাত", "1½", "cup", "ld"),
  f("Fish curry", "মাছ", "1", "piece", "ld"),
  f("Small fish", "ছোট মাছ", "½", "cup", "ld"),
  f("Chicken (no skin)", "মুরগির মাংস (চামড়া ছাড়া)", "1", "piece", "ld"),
  f("Dal (lentil)", "ডাল", "1", "cup", "ld"),
  f("Leafy vegetables", "শাক", "1", "cup", "ld"),
  f("Salad", "সালাদ", "1", "cup", "ld"),
  f("Lemon", "লেবু", "1", "slice", "l"),
  f("Khichuri (soft)", "নরম খিচুড়ি", "1", "cup", "ld"),
  f("Vegetable soup", "সবজির স্যুপ", "1", "cup", "ad"),
  f("Chicken soup", "মুরগির স্যুপ", "1", "cup", "ad"),
  f("Boiled chickpeas", "সিদ্ধ ছোলা", "½", "cup", "a"),
  f("Puffed rice (muri)", "মুড়ি", "1", "cup", "a"),
  f("Toast biscuit", "টোস্ট বিস্কুট", "2", "piece", "am"),
  f("Nuts", "বাদাম", "1", "tbsp", "am"),
  f("Sour yoghurt", "টক দই", "½", "cup", "la"),
  f("Coconut water", "ডাবের পানি", "1", "glass", "ma"),
  f("Milk", "দুধ", "1", "cup", "bn"),
  f("Skimmed milk", "সর ছাড়া দুধ", "1", "cup", "bn"),
];

const LETTER: Record<string, string> = { early: "e", breakfast: "b", midmorning: "m", lunch: "l", afternoon: "a", dinner: "d", bedtime: "n" };

/** Foods for a meal, its own first. */
export const foodsFor = (meal: string): Food[] => [...FOODS].sort((a, b) => Number(b.meals.includes(LETTER[meal])) - Number(a.meals.includes(LETTER[meal])));

export const foodNamed = (label: string): Food | undefined => FOODS.find((x) => x.label.toLowerCase() === label.trim().toLowerCase());

const chart = (rows: Record<string, (string | [food: string, amount: string])[]>): DietItem[] =>
  Object.entries(rows).flatMap(([meal, foods]) =>
    foods.map((x) => {
      const [name, amount] = typeof x === "string" ? [x, undefined] : x;
      const food = foodNamed(name)!;
      return newDietItem(meal, mealOf(meal).time, { ...food, ...(amount ? { amount } : {}) });
    }),
  );

/** Starting points in the Groups tab. Not for a patient as they are: the doctor sets the amounts. */
export const DIET_SAMPLES: { id: string; name: string; items: DietItem[] }[] = [
  {
    id: "sample-diet-diabetic", name: "Diabetes",
    items: chart({
      breakfast: ["Ruti (whole wheat)", "Mixed vegetables", "Boiled egg", "Tea without sugar"],
      midmorning: ["Guava"],
      lunch: ["Rice", "Fish curry", "Dal (lentil)", "Leafy vegetables", "Salad"],
      afternoon: ["Boiled chickpeas", "Tea without sugar"],
      dinner: ["Ruti (whole wheat)", "Mixed vegetables", "Chicken (no skin)"],
      bedtime: ["Skimmed milk"],
    }),
  },
  {
    id: "sample-diet-weight", name: "Weight reducing",
    items: chart({
      early: ["Warm water"],
      breakfast: ["Oats", "Boiled egg"],
      midmorning: ["Apple"],
      lunch: [["Brown rice", "1"], "Small fish", "Leafy vegetables", "Salad"],
      afternoon: ["Cucumber", "Tea without sugar"],
      dinner: [["Ruti (whole wheat)", "1"], "Mixed vegetables", "Dal (lentil)"],
    }),
  },
  {
    id: "sample-diet-protein", name: "High protein",
    items: chart({
      breakfast: ["Ruti (whole wheat)", ["Boiled egg", "2"], "Milk"],
      midmorning: ["Banana", "Nuts"],
      lunch: [["Rice", "2"], ["Fish curry", "2"], "Dal (lentil)", "Mixed vegetables"],
      afternoon: ["Boiled chickpeas", "Sour yoghurt"],
      dinner: ["Rice", ["Chicken (no skin)", "2"], "Dal (lentil)", "Mixed vegetables"],
      bedtime: ["Milk"],
    }),
  },
  {
    id: "sample-diet-soft", name: "Soft diet",
    items: chart({
      breakfast: ["Suji (semolina)", "Boiled egg"],
      midmorning: ["Banana"],
      lunch: ["Khichuri (soft)", "Papaya"],
      afternoon: ["Vegetable soup"],
      dinner: ["Khichuri (soft)", "Chicken soup"],
      bedtime: ["Milk"],
    }),
  },
];
