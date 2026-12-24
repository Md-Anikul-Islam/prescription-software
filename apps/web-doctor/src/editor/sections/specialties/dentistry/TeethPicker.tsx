import { useState } from "react";
import type { EditorUi } from "../../../store/EditorUi";
import { CHART_ROWS, chartOrder, QUADRANT_NAME, toggleTooth, type ToothSet } from "./teeth";
import { TeethCrossView } from "./TeethText";

/**
 * Tooth chart for one item. Shown to dentists, and to anyone opening an item
 * that already has teeth. A button in the item's row until opened or filled in.
 */
export function TeethPicker({ ui, value, onChange }: { ui: EditorUi; value: string[] | undefined; onChange: (teeth: string[] | undefined) => void }) {
  const [open, setOpen] = useState(false);
  if (ui.forGroup || (ui.specialty !== "dental" && !value?.length)) return null;
  return (
    <div className={`rxe-rowteeth${open || value?.length ? " is-wide" : ""}`}>
      <div className="rxe-teeth-bar">
        <button type="button" className={`rxe-chip${open ? " is-on" : ""}`} aria-expanded={open} onClick={() => setOpen(!open)}>
          {value?.length ? "Change teeth" : "Teeth"}
        </button>
        {!!value?.length && (
          <>
            <TeethCrossView teeth={value} />
            <button type="button" className="rxe-link" onClick={() => onChange(undefined)}>
              Clear
            </button>
          </>
        )}
      </div>
      {open && (
        <div className="rxe-toothchart">
          {(["adult", "baby"] as const).map((set) => (
            <Chart key={set} set={set} value={value} onPick={(t) => onChange(toggleTooth(value, t))} />
          ))}
          <small className="rxe-muted">The patient's right is on the left.</small>
        </div>
      )}
    </div>
  );
}

function Chart({ set, value, onPick }: { set: ToothSet; value: string[] | undefined; onPick: (tooth: string) => void }) {
  return (
    <div>
      <div className="rxe-group-label">{set === "adult" ? "Adult" : "Baby"}</div>
      <div className={`rxe-toothgrid is-${set}`}>
        {CHART_ROWS.flat().map((q) => (
          <div key={q} role="group" aria-label={QUADRANT_NAME[q]}>
            {chartOrder(q, set).map((n) => {
              const on = !!value?.includes(q + n);
              return (
                <button key={n} type="button" className={on ? "is-on" : ""} aria-pressed={on} aria-label={`${QUADRANT_NAME[q]} ${n}`} onClick={() => onPick(q + n)}>
                  {n}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
