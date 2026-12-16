import { observer } from "mobx-react-lite";
import type { SectionEditorProps } from "../../types";
import { sheetOf, type SpecialtyModule } from "../model";

/**
 * A specialty sheet as a form: selects become chips, the rest are inputs.
 * A specialty folder can replace this with its own editor (see gynecology).
 */
export function makeSpecialtyEditor(m: SpecialtyModule) {
  const SpecialtyEditor = observer(function SpecialtyEditor({ doc }: SectionEditorProps) {
    const sheet = sheetOf(doc.content, m.id);
    return (
      <div className="rxe-panel-stack rxe-sheet">
        {m.fields.map((f) => {
          const value = sheet[f.id] ?? "";
          const set = (v: string) => doc.setSpecialtyField(m.id, f.id, v);
          if ((f.kind === "select" || f.kind === "chips") && f.options) {
            return (
              <div key={f.id} className="rxe-field">
                <span>{f.label}</span>
                <div className="rxe-chips">
                  {f.options.map((o) => (
                    <button
                      key={o}
                      type="button"
                      className={`rxe-chip${value === o ? " is-on" : ""}`}
                      aria-pressed={value === o}
                      onClick={() => set(value === o ? "" : o)}
                    >
                      {o}
                    </button>
                  ))}
                </div>
              </div>
            );
          }
          return (
            <label key={f.id} className="rxe-field">
              <span>{f.label}</span>
              <input
                className="rxe-input"
                value={value}
                inputMode={f.kind === "number" ? "decimal" : undefined}
                placeholder={f.placeholder}
                onChange={(e) => set(e.target.value)}
              />
            </label>
          );
        })}
      </div>
    );
  });
  return SpecialtyEditor;
}
