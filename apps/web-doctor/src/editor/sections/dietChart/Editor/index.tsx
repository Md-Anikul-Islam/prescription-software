import { observer } from "mobx-react-lite";
import { useState } from "react";
import type { TermSection } from "../../../../catalog/search";
import type { DietItem } from "../../../content";
import { AddBox } from "../../shared/AddBox";
import { ItemRows } from "../../shared/ItemRows";
import { fixedOptions, PickInput } from "../../shared/PickInput";
import type { SectionEditorProps } from "../../types";
import { foodNamed, foodsFor } from "../foods";
import { formatDiet } from "../format";
import { DIET_AMOUNTS, DIET_UNITS, MEALS, mealOf, mealTime, newDietItem } from "../model";

const CATALOG = { sections: ["diet"] as TermSection[] };
const AMOUNTS = fixedOptions(DIET_AMOUNTS.map((v) => ({ value: v, label: v })));
const UNITS = fixedOptions(DIET_UNITS.map((u) => ({ value: u.value, label: u.label })));

/** Diet chart: choose the meal and its time, add foods, then how much of each. */
export const DietChartEditor = observer(function DietChartEditor(props: SectionEditorProps) {
  const { doc, ui } = props;
  const { diet } = doc.content;
  const [picked, setPicked] = useState("breakfast");
  /** Times set before the meal has a food to keep them. */
  const [times, setTimes] = useState<Record<string, string>>({});
  const at = ui.active?.itemIndex;
  // The open pad line's meal wins, so clicking a food shows its own meal.
  const meal = (at != null && at >= 0 && diet[at]?.meal) || picked;
  const inMeal = diet.filter((d) => d.meal === meal);
  const time = inMeal.length ? mealTime(doc.content, meal) : times[meal] ?? mealOf(meal).time;

  const setTime = (t: string) => {
    if (!t) return;
    setTimes({ ...times, [meal]: t });
    diet.forEach((d, i) => d.meal === meal && doc.updateItem("diet", i, { time: t }));
  };

  return (
    <div className="rxe-panel-stack">
      <div className="rxe-chips" role="radiogroup" aria-label="Meal">
        {MEALS.map((m) => {
          const n = diet.filter((d) => d.meal === m.key).length;
          return (
            <button
              key={m.key}
              type="button"
              role="radio"
              aria-checked={m.key === meal}
              title={m.labelBn}
              className={`rxe-chip${m.key === meal ? " is-on" : ""}`}
              onClick={() => {
                setPicked(m.key);
                ui.open("diet", "list");
              }}
            >
              {m.label}
              {n > 0 && <span className="rxe-chip-count">{n}</span>}
            </button>
          );
        })}
        <label className="rxe-diet-time">
          <span>Time</span>
          <input className="rxe-input" type="time" aria-label={`${mealOf(meal).label} time`} value={time} onChange={(e) => setTime(e.target.value)} />
        </label>
      </div>
      <AddBox
        key={meal}
        recentKey="diet"
        added={inMeal.map((x) => x.label)}
        catalog={CATALOG}
        common={foodsFor(meal)}
        placeholder={`Type a food for ${mealOf(meal).label.toLowerCase()} and press Enter`}
        onAdd={(s) => {
          const known = foodNamed(s.label);
          ui.open("diet", "list", doc.addItem("diet", newDietItem(meal, time, { label: s.label, labelBn: s.labelBn ?? known?.labelBn, amount: known?.amount, unit: known?.unit })));
        }}
      />
      <ItemRows
        {...props}
        format={formatDiet}
        listKey="diet"
        row={(i) => {
          const it = diet[i];
          const set = (patch: Partial<DietItem>) => doc.updateItem("diet", i, patch);
          return {
            label: it.label,
            sub: it.labelBn,
            fields: (
              <>
                <PickInput label="How much" value={it.amount} options={AMOUNTS} free width={84} onPick={(v) => set({ amount: v || undefined })} />
                <PickInput label="Unit" value={it.unit} options={UNITS} free width={100} onPick={(v) => set({ unit: v || undefined })} />
              </>
            ),
            note: { section: "diet", item: it.label, value: it.note, onSave: (note) => set({ note: note || undefined }) },
          };
        }}
      />
    </div>
  );
});
