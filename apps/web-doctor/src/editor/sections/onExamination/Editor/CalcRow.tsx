import { observer } from "mobx-react-lite";
import { useEffect, useState } from "react";
import { ACTIVITY_MULTIPLIERS } from "../../../../lib/clinicalCalculators";
import { useEditor } from "../../../store/context";
import type { SectionEditorProps } from "../../types";
import {
  CALC_IDS,
  CALC_LABEL,
  DEFAULT_ACTIVITY,
  calcFinding,
  calcNeeds,
  calcPatient,
  calcTermId,
  calcValue,
  parseCalcTermId,
  staleCalcFindings,
  type CalcId,
} from "../calc";

/**
 * Calculators under the vitals grid: one pill each, worked out from height,
 * weight, BP and the patient's age and sex. A click adds the result to O/E
 * (or takes it off again); added results follow the vitals as they change.
 */
export const CalcRow = observer(function CalcRow({ doc, ui }: SectionEditorProps) {
  const { visit } = useEditor();
  const vitals = doc.content.oe.vitals;
  const findings = doc.content.oe.findings;
  const patient = calcPatient(visit.patient);
  // An added TDEE or eGFR brings back its activity level or creatinine.
  const inputOf = (id: CalcId) => findings.map((f) => parseCalcTermId(f.termId)).find((c) => c?.id === id)?.input;
  const [creatinine, setCreatinine] = useState(() => inputOf("egfr") ?? "");
  const [activity, setActivity] = useState(() => inputOf("tdee") ?? DEFAULT_ACTIVITY);

  // Keep added results in step with the vitals.
  const stale = staleCalcFindings(findings, vitals, patient);
  const staleKey = stale.map((s) => `${s.index}=${s.value}`).join("|");
  useEffect(() => {
    for (const s of stale) doc.updateItem("oe", s.index, { value: s.value });
  }, [staleKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (ui.forGroup) return null;

  const addedAt = (id: CalcId) => findings.findIndex((f) => parseCalcTermId(f.termId)?.id === id);
  const toggle = (id: CalcId, input?: string) => {
    const at = addedAt(id);
    if (at >= 0) {
      doc.removeItem("oe", at);
      ui.itemRemoved("oe", at);
      return;
    }
    const f = calcFinding(id, input, vitals, patient);
    if (f) doc.addItem("oe", f);
  };
  /** TDEE activity or eGFR creatinine changed: an added result is updated in place. */
  const setInput = (id: CalcId, input: string) => {
    const at = addedAt(id);
    if (at < 0) return;
    const value = calcValue(id, input, vitals, patient);
    if (value) doc.updateItem("oe", at, { value, termId: calcTermId(id, input) });
  };

  const who = [patient.ageYears != null ? `${patient.ageYears} y` : "", patient.sex === "male" ? "M" : patient.sex === "female" ? "F" : ""]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="rxe-quick rxe-calc">
      <span className="rxe-quick-label">Calculators{who ? ` · from vitals, ${who}` : " · from vitals"}</span>
      <div className="rxe-chips">
        {CALC_IDS.map((id) => {
          const input = id === "tdee" ? activity : id === "egfr" ? creatinine.trim() : undefined;
          const value = calcValue(id, input, vitals, patient);
          const needs = calcNeeds(id, vitals, patient);
          const on = addedAt(id) >= 0;
          const pill = (
            <button
              type="button"
              className={`rxe-chip${on ? " is-on" : ""}`}
              aria-pressed={on}
              disabled={!on && !value}
              title={
                on
                  ? "Added to O/E. Click to take it off."
                  : value
                    ? "Add to O/E"
                    : id === "egfr" && !needs.length
                      ? "Type serum creatinine"
                      : `Needs ${needs.join(", ")}`
              }
              onClick={() => toggle(id, input)}
            >
              {on ? "✓" : "+"} {CALC_LABEL[id]} {value ? value.replace(/ \(.*\)$/, "") : needs.length ? <small className="rxe-muted">needs {needs.join(", ")}</small> : null}
            </button>
          );
          if (id === "tdee") {
            return (
              <span key={id} className="rxe-calc-group">
                {pill}
                <select
                  className="rxe-input rxe-calc-input"
                  aria-label="Activity level for TDEE"
                  value={activity}
                  onChange={(e) => {
                    setActivity(e.target.value);
                    setInput("tdee", e.target.value);
                  }}
                >
                  {ACTIVITY_MULTIPLIERS.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label} ×{a.factor}
                    </option>
                  ))}
                </select>
              </span>
            );
          }
          if (id === "egfr") {
            return (
              <span key={id} className="rxe-calc-group">
                <input
                  className="rxe-input rxe-calc-input"
                  inputMode="decimal"
                  placeholder="Cr mg/dL"
                  aria-label="Serum creatinine, mg/dL, for eGFR"
                  value={creatinine}
                  onChange={(e) => {
                    setCreatinine(e.target.value);
                    setInput("egfr", e.target.value.trim());
                  }}
                />
                {pill}
              </span>
            );
          }
          return <span key={id}>{pill}</span>;
        })}
      </div>
    </div>
  );
});
