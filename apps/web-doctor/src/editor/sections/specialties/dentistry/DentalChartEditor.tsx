import { observer } from "mobx-react-lite";
import { useState } from "react";
import { useEditor } from "../../../store/context";
import { todayIso } from "../../shared/padFormat";
import type { SectionEditorProps } from "../../types";
import { formLines, formSheet } from "../forms";
import { dentalChart, fdi, FINDINGS, GRADES, hasDetail, marksOf, setDetail, setFinding, SURFACES, type Finding } from "./chart";
import { DentitionChips, dentitionFor, Odontogram } from "./Odontogram";
import { cleanTeeth, toggleTooth } from "./teeth";
import { TeethText } from "./TeethText";

/** Dental chart in On examination: click teeth, then what is found on them, then the surfaces or grade. */
export const DentalChartEditor = observer(function DentalChartEditor({ doc, ui }: SectionEditorProps) {
  const { visit } = useEditor();
  const sheet = formSheet(doc.content, dentalChart);
  // A finding clicked on the pad opens with its teeth selected.
  const at = ui.active?.itemIndex;
  const opened = at == null ? undefined : FINDINGS[dentalChart.lineBase - at];
  const [teeth, setTeeth] = useState<string[]>(() => (opened ? marksOf(sheet[opened.id]).map((m) => m.tooth) : []));
  const [set, setSet] = useState(() => {
    const charted = FINDINGS.flatMap((f) => marksOf(sheet[f.id]));
    const baby = charted.some((m) => /[A-E]$/.test(m.tooth));
    const adult = charted.some((m) => /\d$/.test(m.tooth));
    return baby && adult ? "both" : baby ? "baby" : adult ? "adult" : dentitionFor(visit.patient?.ageYears);
  });
  const lines = formLines(doc.content, dentalChart, todayIso());

  const write = (patch: Record<string, string>) => {
    for (const [id, v] of Object.entries(patch)) doc.setSpecialtyField(dentalChart.id, id, v);
  };
  /** On every selected tooth, or not at all. */
  const all = (f: Finding, test: (detail: string) => boolean = () => true) => {
    const marks = marksOf(sheet[f.id]);
    return teeth.length > 0 && teeth.every((t) => marks.some((m) => m.tooth === t && test(m.detail)));
  };
  const detailed = FINDINGS.filter((f) => f.detail && all(f));

  return (
    <div className="rxe-panel-stack">
      <DentitionChips value={set} onChange={setSet} />
      <Odontogram set={set} sheet={sheet} selected={teeth} onToggle={(t) => setTeeth(toggleTooth(teeth, t) ?? [])} />
      <div className="rxe-odonto-pick" aria-live="polite">
        {teeth.length ? (
          <>
            <strong>{teeth.map(fdi).join(", ")}</strong>
            <button type="button" className="rxe-link" onClick={() => setTeeth([])}>
              Clear selection
            </button>
          </>
        ) : (
          <span className="rxe-muted">Click one or more teeth, then choose the finding.</span>
        )}
      </div>
      <div className="rxe-chips" role="group" aria-label="Findings">
        {FINDINGS.map((f) => {
          const on = all(f);
          return (
            <button key={f.id} type="button" className={`rxe-chip${on ? " is-on" : ""}`} aria-pressed={on} disabled={!teeth.length} onClick={() => write(setFinding(sheet, f.id, teeth, !on))}>
              <span className="rxe-odonto-dot" style={{ background: f.color }} aria-hidden="true" />
              {f.label}
            </button>
          );
        })}
      </div>
      {detailed.map((f) => (
        <div key={f.id} className="rxe-glass-row">
          <span>{f.label}</span>
          <div className="rxe-chips" role="group" aria-label={`${f.label} ${f.detail === "grade" ? "grade" : "surfaces"}`}>
            {(f.detail === "grade" ? GRADES.map((g) => ({ id: g, label: `Grade ${g}` })) : SURFACES).map((o) => {
              const on = all(f, (d) => hasDetail(f, d, o.id));
              return (
                <button key={o.id} type="button" className={`rxe-chip${on ? " is-on" : ""}`} aria-pressed={on} title={o.label} onClick={() => write({ [f.id]: setDetail(sheet, f, teeth, o.id, !on) })}>
                  {f.detail === "grade" ? o.label : `${o.id} · ${o.label}`}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {lines.length > 0 && (
        <ul className="rxe-odonto-lines" aria-label="Charted">
          {lines.map((l) => {
            const f = FINDINGS[dentalChart.lineBase - l.index];
            return (
              <li key={l.index}>
                <button type="button" title="Select these teeth" onClick={() => setTeeth(cleanTeeth(marksOf(sheet[f.id]).map((m) => m.tooth)))}>
                  <span className="rxe-odonto-dot" style={{ background: f.color }} aria-hidden="true" />
                  <TeethText text={l.text} />
                </button>
                <button type="button" className="rxe-icon-btn is-remove" aria-label={`Remove ${f.label}`} title="Remove" onClick={() => write({ [f.id]: "" })}>
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
});
