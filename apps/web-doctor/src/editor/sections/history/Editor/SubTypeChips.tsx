import type { HxSubType } from "../../types";
import { HX_SUBTYPES } from "../meta";

/** What the chips choose: a history type, or a specialty form ("form:eye-history"). */
export type HxChoice = HxSubType | `form:${string}`;
export const isFormChoice = (v: HxChoice): v is `form:${string}` => v.startsWith("form:");

/** Sub-type filter chips with counts; the chosen one is where new items go. */
export function SubTypeChips({
  value,
  counts,
  onChange,
  forms,
}: {
  value: HxChoice;
  counts: Partial<Record<HxSubType, number>>;
  onChange: (v: HxChoice) => void;
  /** Specialty history chips, shown first (gynae, eye…). */
  forms: { id: string; label: string; filled: boolean }[];
}) {
  return (
    <div className="rxe-chips" role="radiogroup" aria-label="History type">
      {forms.map((f) => {
        const on = value === `form:${f.id}`;
        return (
          <button key={f.id} type="button" role="radio" aria-checked={on} className={`rxe-chip${on ? " is-on" : ""}`} onClick={() => onChange(`form:${f.id}`)}>
            {f.label}
            {f.filled && <span className="rxe-chip-count">✓</span>}
          </button>
        );
      })}
      {HX_SUBTYPES.map((s) => (
        <button
          key={s.key}
          type="button"
          role="radio"
          aria-checked={value === s.key}
          className={`rxe-chip${value === s.key ? " is-on" : ""}`}
          onClick={() => onChange(s.key)}
        >
          {s.label}
          {counts[s.key] ? <span className="rxe-chip-count">{counts[s.key]}</span> : null}
        </button>
      ))}
    </div>
  );
}
