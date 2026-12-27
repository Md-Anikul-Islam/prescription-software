import { observer } from "mobx-react-lite";
import { useClinicalSettings } from "../../../../catalog/clinical";
import { gridVitals } from "../../../../catalog/clinicalRules";
import type { SectionEditorProps } from "../../types";
import { VITALS } from "../meta";
import { computeBmi, vitalFlags } from "../vitals";

/**
 * Basic examination: one input per vital, BMI computed, high/low flags.
 * Prefill from the assistant's `QueueItem.vitalsJson` comes with E-07.
 */
export const VitalsGrid = observer(function VitalsGrid({ doc }: SectionEditorProps) {
  const settings = useClinicalSettings();
  const v = doc.content.oe.vitals;
  const flags = new Map(vitalFlags(v).map((f) => [f.key, f.level]));
  const vitals = gridVitals(VITALS, settings.vitals, v);
  return (
    <fieldset className="rxe-vitals">
      <legend>Basic examination</legend>
      {vitals.map((def) => {
        const value = def.computed ? v.bmi || computeBmi(v.height, v.weight) : v[def.key] ?? "";
        const flag = flags.get(def.key);
        return (
          <label key={def.key} className={flag ? `is-${flag}` : ""}>
            <span>
              {def.label}
              {flag && <em> {flag}</em>}
            </span>
            <span className="rxe-vital-input">
              <input
                value={value}
                readOnly={def.computed}
                inputMode={def.key === "bp" ? "text" : "decimal"}
                placeholder={def.placeholder ?? (def.key === "bp" ? "120/80" : "")}
                onChange={(e) => doc.setVital(def.key, e.target.value)}
              />
              <small>{def.unit}</small>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
});
