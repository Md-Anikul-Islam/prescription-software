import type { HxSubType } from "../../types";
import { HX_SUBTYPES } from "../meta";

/** History type chips with counts; the chosen one is where new items go. */
export function SubTypeChips({
  types,
  value,
  counts,
  onChange,
}: {
  types: readonly HxSubType[];
  value: HxSubType;
  counts: Partial<Record<HxSubType, number>>;
  onChange: (v: HxSubType) => void;
}) {
  return (
    <div className="rxe-chips" role="radiogroup" aria-label="History type">
      {types.map((t) => (
        <button key={t} type="button" role="radio" aria-checked={value === t} className={`rxe-chip${value === t ? " is-on" : ""}`} onClick={() => onChange(t)}>
          {HX_SUBTYPES.find((s) => s.key === t)?.label}
          {counts[t] ? <span className="rxe-chip-count">{counts[t]}</span> : null}
        </button>
      ))}
    </div>
  );
}
