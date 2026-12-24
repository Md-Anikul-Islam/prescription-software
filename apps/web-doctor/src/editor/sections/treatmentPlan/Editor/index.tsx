import { observer } from "mobx-react-lite";
import { useState } from "react";
import type { TermSection } from "../../../../catalog/search";
import type { PlanItem } from "../../../content";
import { AddBox } from "../../shared/AddBox";
import { Chips } from "../../shared/Chips";
import { ItemRows, type ItemRow } from "../../shared/ItemRows";
import { parseDur } from "../../shared/durations";
import { NoteInput } from "../../shared/NoteInput";
import { DateCell, DurationInput } from "../../shared/PickInput";
import { TeethPicker } from "../../specialties/dentistry/TeethPicker";
import type { EditorUi } from "../../../store/EditorUi";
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
      <ItemRows {...props} format={formatTreatmentPlan} listKey="plan" row={(at) => planRow(ui, doc.content.plan[at], (patch) => doc.updateItem("plan", at, patch))} />
    </div>
  );
});

function planRow(ui: EditorUi, item: PlanItem, set: (p: Partial<PlanItem>) => void): ItemRow {
  const physio = item.kind === "physio";
  const showDate = !ui.forGroup && !physio && (ui.specialty === "ortho" || ui.specialty === "dental" || !!item.date);
  const showNext = !physio && (ui.specialty === "ortho" || !!item.nextPlan || !!item.nextDate);
  return {
    label: item.label,
    fields: (
      <>
        {(physio || item.duration) && (
          <DurationInput value={item.duration && `${item.duration.value}${item.duration.unit}`} presets={PHYSIO_DURATIONS} onPick={(v) => set({ duration: parseDur(v) })} />
        )}
        {showDate && <DateCell label="Date" value={item.date} onChange={(date) => set({ date })} />}
      </>
    ),
    note: { section: physio ? "plan.physio" : "plan", item: item.label, value: item.note, onSave: (note) => set({ note: note || undefined }) },
    below: (
      <>
        <TeethPicker ui={ui} value={item.teeth} onChange={(teeth) => set({ teeth })} />
        {showNext && (
          <div className="rxe-row-below">
            <span>Next plan</span>
            <NoteInput compact label="Next plan" placeholder="e.g. remove the cast" value={item.nextPlan} onSave={(v) => set({ nextPlan: v || undefined })} />
            {!ui.forGroup && <DateCell label="Next plan date" value={item.nextDate} onChange={(nextDate) => set({ nextDate })} />}
          </div>
        )}
      </>
    ),
  };
}
