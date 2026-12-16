import { observer } from "mobx-react-lite";
import { useCatalog } from "../../../../catalog/catalog";
import type { RxLine } from "../../../content";
import { Chips } from "../../shared/Chips";
import { NoteInput } from "../../shared/NoteInput";
import type { SectionEditorProps } from "../../types";
import { RX_DOSE_SLOTS, RX_DURATIONS, RX_FORMS, RX_TIMING } from "../meta";
import { formLabel, rxSigBn } from "../format";
import { rememberDose, unitForForm } from "../model";

const UNITS = [
  { value: "tablet", label: "Tablet" },
  { value: "teaspoon", label: "Teaspoon" },
  { value: "ml", label: "ml" },
  { value: "drop", label: "Drop" },
  { value: "puff", label: "Puff" },
];

/**
 * The open Rx line: type, dose, when, how long, note. The dose is remembered
 * for this medicine, so next time it comes filled in.
 */
export const LineEditor = observer(function LineEditor({ doc, ui }: SectionEditorProps) {
  const { index } = useCatalog();
  const remarks = index?.top(["rxnote"], 12) ?? [];
  const i = ui.active?.itemIndex;
  const line = i != null && i >= 0 ? doc.content.rx[i] : undefined;
  if (!line || i == null) {
    return doc.content.rx.length ? <p className="rxe-muted">Click a medicine to change its dose, timing and duration.</p> : null;
  }
  const set = (patch: Partial<RxLine>) => {
    doc.updateItem("rx", i, patch);
    const now = doc.content.rx[i];
    if (now && (patch.dose || patch.timing || patch.duration || patch.unit)) rememberDose(now);
  };
  const presetDose = RX_DOSE_SLOTS.includes(line.dose);
  const presetDuration = RX_DURATIONS.some((d) => d.value === line.duration);
  return (
    <div className="rxe-line-editor">
      <div className="rxe-line-editor-head">
        <strong>{[formLabel(line.form), line.brand, line.strength].filter(Boolean).join(" ")}</strong>
        <span className="rxe-muted">{line.generic}</span>
      </div>
      <div className="rxe-field">
        <span>Type</span>
        <Chips
          options={RX_FORMS.map((o) => ({ value: o.value, label: o.label }))}
          value={line.form}
          onPick={(form) => set({ form: form ?? "", unit: unitForForm(form ?? "") })}
        />
      </div>
      <div className="rxe-field">
        <span>Dose (morning + noon + night)</span>
        <Chips options={RX_DOSE_SLOTS.map((d) => ({ value: d, label: d }))} value={line.dose} onPick={(dose) => set({ dose: dose ?? "", confirmed: true })} />
        <div className="rxe-field-row">
          <NoteInput
            label="Other dose"
            placeholder="e.g. 2+0+2 or 10 units"
            value={presetDose ? "" : line.dose}
            onSave={(dose) => set({ dose, confirmed: true })}
          />
          <label className="rxe-field">
            <span>Unit</span>
            <select className="rxe-input" value={line.unit} onChange={(e) => set({ unit: e.target.value })}>
              <option value="">—</option>
              {UNITS.map((u) => (
                <option key={u.value} value={u.value}>
                  {u.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <div className="rxe-field">
        <span>When</span>
        <Chips options={RX_TIMING.map((t) => ({ value: t.value, label: t.labelBn ?? t.label }))} value={line.timing} onPick={(timing) => set({ timing: timing ?? "" })} lang="bn" />
      </div>
      <div className="rxe-field">
        <span>How long</span>
        <Chips options={RX_DURATIONS.map((t) => ({ value: t.value, label: t.labelBn ?? t.label }))} value={line.duration} onPick={(duration) => set({ duration: duration ?? "" })} lang="bn" />
        <NoteInput
          label="Other duration"
          placeholder="e.g. 10d, 2 months"
          value={presetDuration ? "" : line.duration}
          onSave={(duration) => set({ duration })}
        />
      </div>
      <NoteInput label="Instruction" placeholder="e.g. দুধের সাথে খাবেন" value={line.note} onSave={(note) => set({ note: note || undefined })} />
      {remarks.length > 0 && (
        <Chips options={remarks.map((r) => ({ value: r.label, label: r.label }))} value={line.note} onPick={(note) => set({ note })} lang="bn" />
      )}
      <p className="rxe-sig-preview" lang="bn">
        Prints as: {rxSigBn(line) || "—"}
      </p>
    </div>
  );
});
