import { observer } from "mobx-react-lite";
import type { RxLine } from "../../../content";
import { Planned } from "../../shared/Planned";
import type { SectionEditorProps } from "../../types";
import { RX_DOSE_SLOTS, RX_DURATIONS, RX_TIMING } from "../meta";
import { formLabel, rxSigBn } from "../format";

/**
 * The open Rx line: dose slots, when, duration. Medicine type switch, unit,
 * note, default resolution and dose checks come with E-12.
 */
export const LineEditor = observer(function LineEditor({ doc, ui }: SectionEditorProps) {
  const i = ui.active?.itemIndex;
  const line = i != null && i >= 0 ? doc.content.rx[i] : undefined;
  if (!line || i == null) return <p className="rxe-muted">Click a medicine to change its dose, timing and duration.</p>;
  const set = (patch: Partial<RxLine>) => doc.updateItem("rx", i, patch);
  const chip = (on: boolean, label: string, onClick: () => void, lang?: string) => (
    <button key={label} type="button" className={`rxe-chip${on ? " is-on" : ""}`} aria-pressed={on} lang={lang} onClick={onClick}>
      {label}
    </button>
  );
  return (
    <div className="rxe-line-editor">
      <div className="rxe-line-editor-head">
        <strong>{[formLabel(line.form), line.brand, line.strength].filter(Boolean).join(" ")}</strong>
        <span className="rxe-muted">{line.generic}</span>
      </div>
      <div className="rxe-field">
        <span>Dose</span>
        <div className="rxe-chips">{RX_DOSE_SLOTS.map((d) => chip(line.dose === d, d, () => set({ dose: d, confirmed: true })))}</div>
      </div>
      <div className="rxe-field">
        <span>When</span>
        <div className="rxe-chips">{RX_TIMING.map((t) => chip(line.timing === t.value, t.labelBn ?? t.label, () => set({ timing: t.value }), "bn"))}</div>
      </div>
      <div className="rxe-field">
        <span>Duration</span>
        <div className="rxe-chips">{RX_DURATIONS.map((t) => chip(line.duration === t.value, t.labelBn ?? t.label, () => set({ duration: t.value }), "bn"))}</div>
      </div>
      <p className="rxe-sig-preview" lang="bn">
        {rxSigBn(line)}
      </p>
      <Planned task="E-12">Medicine type switch, unit, note, Save as my dose, Check dose and allergy blocks.</Planned>
    </div>
  );
});
