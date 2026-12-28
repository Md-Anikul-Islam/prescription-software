import { observer } from "mobx-react-lite";
import { todayIso } from "../../shared/padFormat";
import { NoteInput } from "../../shared/NoteInput";
import { fixedOptions, PickInput } from "../../shared/PickInput";
import { blockText, formSheet } from "../../specialties/forms";
import { multiOf, toggleMulti, val } from "../../specialties/forms/text";
import {
  ACUITY,
  BASES,
  cleanPower,
  copyEye,
  EYES,
  eyeGlassForm,
  GLASS_USES,
  glassWarnings,
  LENS_TYPES,
  nearPower,
  planoEye,
  powerOptions,
  transposed,
  type Eye,
} from "../../specialties/eye/glass";
import type { SectionEditorProps } from "../../types";

const same = (list: readonly string[]) => fixedOptions(list.map((v) => ({ value: v, label: v })));
const SPH = powerOptions(20, { plano: true });
const CYL = powerOptions(8);
const ADD = powerOptions(4, { only: "+" });
const PRISM = same(["0.5", "1", "1.5", "2", "2.5", "3", "4", "5", "6"]);
/** Every 5°, and any typed degree. */
const AXIS = same(Array.from({ length: 36 }, (_, i) => String((i + 1) * 5)));

type Col = { id: string; head: string; unit?: string; options: (t: string) => { value: string; label: string }[]; clean?: (v: string) => string };
const digits = (v: string) => v.replace(/[^\d.]/g, "");
const COLS: Col[] = [
  { id: "sph", head: "SPH", unit: "D", options: SPH, clean: cleanPower },
  { id: "cyl", head: "CYL", unit: "D", options: CYL, clean: cleanPower },
  { id: "axis", head: "Axis", unit: "°", options: AXIS, clean: digits },
  { id: "va", head: "V/A", options: same(ACUITY) },
  { id: "add", head: "Add", unit: "D", options: ADD, clean: (v) => cleanPower(/^\s*[\d.]+\s*$/.test(v) ? `+${v.trim()}` : v) },
  { id: "prism", head: "Prism", unit: "Δ", options: PRISM, clean: digits },
  { id: "base", head: "Base", options: same(BASES) },
];

/** Glasses: both eyes in one table, then PD, lens, use and remarks. */
export const EyeGlassEditor = observer(function EyeGlassEditor({ doc }: SectionEditorProps) {
  const sheet = formSheet(doc.content, eyeGlassForm);
  const set = (patch: Record<string, string>) => {
    for (const [id, v] of Object.entries(patch)) doc.setSpecialtyField(eyeGlassForm.id, id, v);
  };
  const plano = (eyes: readonly Eye[]) => eyes.every((e) => val(sheet, `sph${e}`) === "Plano" && !val(sheet, `cyl${e}`));
  const setPlano = (eyes: readonly Eye[]) => {
    const on = plano(eyes);
    for (const e of eyes) set(on ? { [`sph${e}`]: "" } : planoEye(e));
  };
  const swap = transposed(sheet);
  const warnings = glassWarnings(sheet);
  const near = nearPower(sheet);
  const written = Object.keys(sheet).length > 0;
  const chips = (id: string, label: string, options: string[]) => (
    <div className="rxe-glass-row">
      <span>{label}</span>
      <div className="rxe-chips" role="group" aria-label={label}>
        {/* A lens typed in an older prescription stays as a choice of its own. */}
        {[...new Set([...options, ...multiOf(sheet[id])])].map((o, _i, all) => {
          const on = multiOf(sheet[id]).includes(o);
          return (
            <button key={o} type="button" className={`rxe-chip${on ? " is-on" : ""}`} aria-pressed={on} onClick={() => set({ [id]: toggleMulti(sheet[id], o, all) })}>
              {o}
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="rxe-panel-stack rxe-glass">
      <div className="rxe-chips" role="group" aria-label="Quick fill">
        {([["Plano, both", EYES], ["Right plano", ["R"]], ["Left plano", ["L"]]] as [string, readonly Eye[]][]).map(([label, eyes]) => (
          <button key={label} type="button" className={`rxe-chip${plano(eyes) ? " is-on" : ""}`} aria-pressed={plano(eyes)} onClick={() => setPlano(eyes)}>
            {label}
          </button>
        ))}
        <button type="button" className="rxe-chip" disabled={!COLS.some((c) => val(sheet, `${c.id}R`))} onClick={() => set(copyEye(sheet, "R", "L"))}>
          Copy right to left
        </button>
        <button type="button" className="rxe-chip" disabled={!Object.keys(swap).length} title="The same lens with the other cylinder sign" onClick={() => set(swap)}>
          Transpose CYL
        </button>
        {written && (
          <button type="button" className="rxe-link" onClick={() => set(Object.fromEntries(Object.keys(sheet).map((k) => [k, ""])))}>
            Clear all
          </button>
        )}
      </div>

      <table className="rxe-glass-table">
        <thead>
          <tr>
            <td />
            {COLS.map((c) => (
              <th key={c.id} scope="col">
                {c.head}
                {c.unit && <small> ({c.unit})</small>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {EYES.map((e) => (
            <tr key={e}>
              <th scope="row">
                {e === "R" ? "Right" : "Left"} <small>{e === "R" ? "OD" : "OS"}</small>
              </th>
              {COLS.map((c) => (
                <td key={c.id}>
                  <PickInput
                    label={`${e === "R" ? "Right" : "Left"} ${c.head}`}
                    placeholder=""
                    value={sheet[c.id + e] ?? ""}
                    options={c.options}
                    free
                    onPick={(raw) => {
                      const v = c.clean ? c.clean(raw) : raw;
                      // The reading add is nearly always the same for both eyes.
                      const both = c.id === "add" && e === "R" && val(sheet, "addL") === val(sheet, "addR");
                      set(both ? { addR: v, addL: v } : { [c.id + e]: v });
                    }}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {(near || warnings.length > 0) && (
        <div aria-live="polite">
          {near && <p className="rxe-muted rxe-glass-near">{near}</p>}
          {warnings.map((w) => (
            <p key={w} className="rxe-form-hint">
              {w}
            </p>
          ))}
        </div>
      )}

      <div className="rxe-glass-row">
        <span>PD (mm)</span>
        <div className="rxe-glass-pd">
          {([["pd", "Distance"], ["pdNear", "Near"]] as const).map(([id, label]) => (
            <label key={id}>
              <small>{label}</small>
              {/* Two eyes may be written apart: 31/30. */}
              <input className="rxe-input" inputMode="decimal" value={sheet[id] ?? ""} placeholder={id === "pd" ? "62" : "59"} onChange={(ev) => set({ [id]: ev.target.value.replace(/[^\d./]/g, "") })} />
            </label>
          ))}
        </div>
      </div>
      {chips("lensType", "Lens", LENS_TYPES)}
      {chips("use", "Use", GLASS_USES)}
      <div className="rxe-glass-row">
        <span>Remarks</span>
        <NoteInput compact label="Remarks" placeholder="e.g. check again after 6 months" value={sheet.remarks} onSave={(v) => set({ remarks: v })} />
      </div>
      {written && (
        <p className="rxe-muted rxe-glass-sum">
          {eyeGlassForm.blocks.map((b) => blockText(b, sheet, todayIso())).filter(Boolean).join(" · ")}
        </p>
      )}
    </div>
  );
});
