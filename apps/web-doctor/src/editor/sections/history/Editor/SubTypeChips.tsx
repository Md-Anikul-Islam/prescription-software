import type { HxSubType } from "../../types";
import { HX_SUBTYPES } from "../meta";

/** Sub-type filter chips with counts; the chosen one is where new items go. */
export function SubTypeChips({
  value,
  counts,
  onChange,
  form,
}: {
  value: HxSubType | "form";
  counts: Partial<Record<HxSubType, number>>;
  onChange: (v: HxSubType | "form") => void;
  /** Specialty history chip, shown first (gynae). */
  form?: { label: string; filled: boolean };
}) {
  return (
    <div className="rxe-chips" role="radiogroup" aria-label="History type">
      {form && (
        <button type="button" role="radio" aria-checked={value === "form"} className={`rxe-chip${value === "form" ? " is-on" : ""}`} onClick={() => onChange("form")}>
          {form.label}
          {form.filled && <span className="rxe-chip-count">✓</span>}
        </button>
      )}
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
