import { observer } from "mobx-react-lite";
import type { ReactNode } from "react";
import { useDoseRules } from "../../../../catalog/doseRules";
import type { RxLine } from "../../../content";
import { useEditor } from "../../../store/context";
import type { RxDocument } from "../../../store/RxDocument";
import { todayIso } from "../../shared/padFormat";
import { doseText, guideFor, guideHint, guidePatient, isApplied, type DosePatch, type Guide, type GuidePatient } from "../doseGuide";
import { rxSigPartsBn } from "../format";
import { needsDoseCheck } from "../model";

function useGuide(doc: RxDocument, line: RxLine): { guide: Guide | null; patient: GuidePatient } {
  const rules = useDoseRules();
  const { visit } = useEditor();
  const patient = guidePatient(visit.patient, doc.content, todayIso());
  return { guide: guideFor(rules, line, patient), patient };
}

/** A dose from the guide is marked "Check dose" until the doctor confirms or changes it (FEATURE_PLAN §5.6). */
export const applyGuideDose = (doc: RxDocument, index: number, patch: DosePatch) => doc.updateItem("rx", index, { ...patch, doseSource: "standard", confirmed: false });

/**
 * Under the medicine, only when the dose rules have something for this patient
 * (a child, kidney disease or pregnancy), or a dose from them still needs a check.
 */
export const DoseHint = observer(function DoseHint({ doc, index, onMore }: { doc: RxDocument; index: number; onMore: () => void }) {
  const line = doc.content.rx[index];
  const { guide, patient } = useGuide(doc, line);
  const { parts, use } = guide ? guideHint(guide, patient) : { parts: [], use: null };
  const check = needsDoseCheck(line);
  if (!parts.length && !check) return null;
  return (
    <div className="rxe-dosehint">
      {parts.length > 0 && (
        <div className="rxe-dosehint-row">
          <span className="rxe-dosehint-text">
            {parts.map((p) => (
              <span key={p.label}>
                <strong>{p.label}:</strong> {p.text}
              </span>
            ))}
          </span>
          {use && !isApplied(line, use) && (
            <button type="button" className="rxe-dosehint-btn" onClick={() => applyGuideDose(doc, index, use)}>
              Use
            </button>
          )}
          <button type="button" className="rxe-dosehint-btn is-plain" onClick={onMore}>
            More
          </button>
        </div>
      )}
      {check && (
        <div className="rxe-dosehint-row is-check">
          <span className="rxe-dosehint-text">Dose from the dose guide. Check it.</span>
          <button type="button" className="rxe-dosehint-btn" onClick={() => doc.updateItem("rx", index, { confirmed: true })}>
            Dose is right
          </button>
        </div>
      )}
    </div>
  );
});

/** The Dose guide tab of the ☰ menu: the reviewer's advice for this medicine, worked out for this patient. */
export const DoseGuide = observer(function DoseGuide({ doc, index, close, calculator }: { doc: RxDocument; index: number; close: () => void; calculator: ReactNode }) {
  const line = doc.content.rx[index];
  const { guide, patient } = useGuide(doc, line);
  const use = (patch: DosePatch, label: string) => (
    <button
      type="button"
      className="rxe-sugg-btn"
      disabled={isApplied(line, patch)}
      onClick={() => {
        applyGuideDose(doc, index, patch);
        close();
      }}
    >
      {isApplied(line, patch) ? "Used ✓" : label}
    </button>
  );
  const { standard, child, kidney, pregnancy } = guide ?? {};
  const own = patient.child && calculator;

  return (
    <span className="rxe-guide">
      {!guide && <span className="rxe-muted">No dose guide for {line.generic || line.brand || "this medicine"} yet. Your admin can add one in Clinical presets → Dose rules.</span>}
      {standard && (
        <Row label={patient.child ? "Adult" : "Standard"} action={standard.usable ? use(standard.patch, "Use") : null}>
          <span lang="bn">{sigOf(line, standard.patch)}</span>
          {standard.note && <span>{standard.note}</span>}
        </Row>
      )}
      {child && (
        <Row label="Child" on={patient.child} action={child.patch ? use(child.patch, "Use") : null}>
          {child.mgPerKg != null &&
            (child.dose ? (
              <strong>
                {patient.weightKg} kg × {child.mgPerKg} mg/kg{child.capped ? `, at the maximum` : ""} = {child.dose.mg} mg{child.dose.ml != null ? ` = ${doseText(child.dose)}` : ""} per dose
              </strong>
            ) : (
              <span>{child.mgPerKg} mg/kg per dose</span>
            ))}
          {child.times != null && (
            <span>
              {child.times} {child.times === 1 ? "time" : "times"} a day{child.maxMg != null ? `, at most ${child.maxMg} mg per dose` : ""}
            </span>
          )}
          {child.missing && <span className="rxe-guide-missing">{child.missing}</span>}
          {child.note && <span>{child.note}</span>}
        </Row>
      )}
      {kidney && (
        <Row label="Kidney" on={kidney.applies}>
          <span>{kidney.note}</span>
          <span className="rxe-muted">
            {[kidney.below != null && `For eGFR under ${kidney.below}`, patient.egfr != null ? `This patient: eGFR ${patient.egfr}` : "No eGFR or creatinine in this visit"].filter(Boolean).join(". ")}
          </span>
        </Row>
      )}
      {pregnancy && (
        <Row label="Pregnancy" on={pregnancy.applies}>
          <span>{pregnancy.note}</span>
        </Row>
      )}
      {own &&
        (child?.patch ? (
          <details className="rxe-guide-own">
            <summary>Work out another child dose</summary>
            {calculator}
          </details>
        ) : (
          <>
            <span className="rxe-pop-title">Work out a child dose</span>
            {calculator}
          </>
        ))}
    </span>
  );
});

function Row({ label, on, action, children }: { label: string; on?: boolean; action?: ReactNode; children: ReactNode }) {
  return (
    <span className={`rxe-guide-row${on ? " is-on" : ""}`}>
      <span className="rxe-guide-label">{label}</span>
      <span className="rxe-guide-text">{children}</span>
      {action}
    </span>
  );
}

const sigOf = (line: RxLine, patch: DosePatch) => {
  const p = rxSigPartsBn({ ...line, timing: "", duration: "", ...patch });
  return [p.dose, p.timing, p.duration].filter(Boolean).join(", ");
};
