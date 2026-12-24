import { observer } from "mobx-react-lite";
import { useState } from "react";
import type { TermSection } from "../../../../catalog/search";
import type { PlanItem } from "../../../content";
import { AddBox } from "../../shared/AddBox";
import { Chips } from "../../shared/Chips";
import { ItemRows } from "../../shared/ItemRows";
import { NoteInput } from "../../shared/NoteInput";
import { TeethPicker } from "../../specialties/dentistry/TeethPicker";
import type { SectionEditorProps } from "../../types";
import { formatTreatmentPlan } from "../format";
import { newPlanItem } from "../model";
import { PHYSIO_COMMON, PHYSIO_DURATIONS, PLAN_COMMON } from "../suggestions";

/** Catalogue sections suggested here (presets from the platform admin). */
const ALL = { sections: ["plan", "physio"] as TermSection[] };
const PLAN = { sections: ["plan"] as TermSection[] };
const PHYSIO = { sections: ["physio"] as TermSection[] };

const KINDS: { value: "plan" | "physio"; label: string }[] = [
  { value: "plan", label: "Plan" },
  { value: "physio", label: "Physiotherapy" },
];

/**
 * Treatment plan: physiotherapy, diet chart, referral… with a note. Dentists
 * add teeth and a date; orthopaedic doctors list physiotherapy apart, with how
 * long, and write the next plan and its date.
 */
export const TreatmentPlanEditor = observer(function TreatmentPlanEditor(props: SectionEditorProps) {
  const { doc, ui } = props;
  const i = ui.active?.itemIndex;
  const item = i != null && i >= 0 ? doc.content.plan[i] : undefined;
  const ortho = ui.specialty === "ortho";
  const [picked, setKind] = useState<"plan" | "physio">("plan");
  const kind = !ortho ? "plan" : item ? (item.kind ?? "plan") : picked;
  const physio = kind === "physio";
  const set = (patch: Partial<PlanItem>) => i != null && doc.updateItem("plan", i, patch);
  return (
    <div className="rxe-panel-stack">
      {ortho && (
        <Chips
          options={KINDS}
          value={kind}
          onPick={(k) => {
            setKind(k ?? kind);
            ui.open("plan", "list");
          }}
        />
      )}
      <AddBox
        key={kind}
        recentKey={physio ? "plan.physio" : "plan"}
        added={doc.content.plan.map((x) => x.label)}
        catalog={physio ? PHYSIO : ortho ? PLAN : ALL}
        common={physio ? PHYSIO_COMMON : PLAN_COMMON}
        placeholder={physio ? "Type a physiotherapy, e.g. short wave diathermy, and press Enter" : "Type a plan item, e.g. physiotherapy, and press Enter"}
        onAdd={(s) => ui.open("plan", "list", doc.addItem("plan", { ...newPlanItem(s.label), ...(physio ? { kind } : {}) }))}
      />
      <ItemRows format={formatTreatmentPlan} listKey="plan" {...props} />
      {item && i != null && <PlanItemEditor key={i} {...props} item={item} set={set} />}
    </div>
  );
});

const PlanItemEditor = observer(function PlanItemEditor({ ui, item, set }: SectionEditorProps & { item: PlanItem; set: (p: Partial<PlanItem>) => void }) {
  const physio = item.kind === "physio";
  const dated = !ui.forGroup && !physio;
  const showDate = dated && (ui.specialty === "ortho" || ui.specialty === "dental" || !!item.date);
  const showNext = !physio && (ui.specialty === "ortho" || !!item.nextPlan || !!item.nextDate);
  return (
    <div className="rxe-line-editor">
      <div className="rxe-line-editor-head">
        <strong>{item.label}</strong>
      </div>
      <TeethPicker ui={ui} value={item.teeth} onChange={(teeth) => set({ teeth })} />
      {(physio || item.duration) && (
        <div className="rxe-field">
          <span>For how long</span>
          <Chips
            options={PHYSIO_DURATIONS.map((d) => ({ value: `${d.value}${d.unit}`, label: d.label }))}
            value={item.duration && `${item.duration.value}${item.duration.unit}`}
            onPick={(v) => {
              const d = PHYSIO_DURATIONS.find((x) => `${x.value}${x.unit}` === v);
              set({ duration: d && { value: d.value, unit: d.unit } });
            }}
          />
        </div>
      )}
      {showDate && <DateInput label="Date" value={item.date} onChange={(date) => set({ date })} />}
      <NoteInput
        label={showNext ? "Current plan note" : undefined}
        suggest={{ section: physio ? "plan.physio" : "plan", item: item.label }}
        value={item.note} onSave={(note) => set({ note: note || undefined })} />
      {showNext && (
        <div className="rxe-field-row">
          <NoteInput label="Next plan" placeholder="e.g. remove the cast" value={item.nextPlan} onSave={(v) => set({ nextPlan: v || undefined })} />
          {!ui.forGroup && <DateInput label="Next plan date" value={item.nextDate} onChange={(nextDate) => set({ nextDate })} />}
        </div>
      )}
    </div>
  );
});

function DateInput({ label, value, onChange }: { label: string; value: string | undefined; onChange: (v: string | undefined) => void }) {
  return (
    <label className="rxe-field">
      <span>{label}</span>
      <input className="rxe-input" type="date" value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined)} />
    </label>
  );
}
