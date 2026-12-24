import { observer } from "mobx-react-lite";
import type { InvItem } from "../../../content";
import type { TermSection } from "../../../../catalog/search";
import { useToast } from "../../../../lib/toast";
import { invToHistory, defaultInvTicks } from "../../history/transfer";
import { AddBox } from "../../shared/AddBox";
import { TransferBar } from "../../shared/TransferBar";
import { Chips } from "../../shared/Chips";
import { ItemRows } from "../../shared/ItemRows";
import { NoteInput } from "../../shared/NoteInput";
import { todayIso } from "../../shared/padFormat";
import { TeethPicker } from "../../specialties/dentistry/TeethPicker";
import { SidePicker } from "../../specialties/SidePicker";
import type { SectionEditorProps } from "../../types";
import { formatInvestigation } from "../format";
import { newInvestigation } from "../model";
import { INV_COMMON } from "../suggestions";

/** Catalogue sections suggested here (presets from the platform admin). */
const CATALOG = { sections: ["inv"] as TermSection[] };

const MODES = [
  { value: "advised", label: "Advise this test" },
  { value: "report", label: "Has a report" },
] as const;

const FLAGS = [
  { value: "H", label: "High" },
  { value: "L", label: "Low" },
  { value: "N", label: "Normal" },
] as const;

/** Investigation: advise tests, or write a report the patient brought (result, date, flag). */
export const InvestigationEditor = observer(function InvestigationEditor(props: SectionEditorProps) {
  const { doc, ui } = props;
  const i = ui.active?.itemIndex;
  const item = i != null && i >= 0 ? doc.content.inv[i] : undefined;
  const set = (patch: Partial<InvItem>) => i != null && doc.updateItem("inv", i, patch);
  const { toast } = useToast();
  const ticks = new Set(defaultInvTicks(doc.content.inv));
  /** Moves tests to History → Investigation (a report the patient brought from before). */
  const moveToHistory = (indexes: number[]) => {
    const sorted = [...indexes].sort((a, b) => a - b);
    for (const at of sorted) {
      const hx = invToHistory(doc.content.inv[at]);
      // Already in history: the newer result and date win.
      const h = doc.addItem("hx", hx);
      doc.updateItem("hx", h, { fields: { ...doc.content.hx[h].fields, ...hx.fields }, ...(hx.note ? { note: hx.note } : {}) });
    }
    for (const at of [...sorted].reverse()) {
      doc.removeItem("inv", at);
      ui.itemRemoved("inv", at);
    }
    toast(`Moved ${sorted.length} to History → Investigation`, "ok");
  };
  return (
    <div className="rxe-panel-stack">
      <AddBox
        recentKey="inv"
        added={doc.content.inv.map((x) => x.label)}
        catalog={CATALOG}
        common={INV_COMMON}
        placeholder="Type a test, e.g. CBC, and press Enter"
        onAdd={(s) => ui.open("inv", "list", doc.addItem("inv", newInvestigation(s.label)))}
      />
      <ItemRows format={formatInvestigation} listKey="inv" {...props} />
      {!ui.forGroup && (
        <TransferBar
          title="Move to history"
          items={doc.content.inv.map((it, index) => ({
            index,
            label: it.label,
            hint: it.mode === "report" ? [it.value, it.unit].filter(Boolean).join(" ") || "report" : "advised",
            ticked: ticks.has(index),
          }))}
          action={(n) => (n ? `Move ${n} to History → Investigation` : "Tick the tests to move")}
          onApply={moveToHistory}
        />
      )}
      {item && (
        <div className="rxe-line-editor">
          <div className="rxe-line-editor-head">
            <strong>{item.label}</strong>
          </div>
          <div className="rxe-field">
            <span>Type</span>
            <Chips
              options={[...MODES]}
              value={item.mode}
              onPick={(v) => set(v === "report" ? { mode: "report", date: item.date ?? todayIso() } : { mode: "advised" })}
            />
          </div>
          {item.mode === "report" && (
            <>
              <div className="rxe-field-row">
                <NoteInput label="Result" placeholder="e.g. 8.2" value={item.value} onSave={(value) => set({ value: value || undefined })} />
                <NoteInput label="Unit" placeholder="e.g. %" value={item.unit} onSave={(unit) => set({ unit: unit || undefined })} />
                <label className="rxe-field">
                  <span>Date</span>
                  <input className="rxe-input" type="date" value={item.date ?? ""} onChange={(e) => set({ date: e.target.value || undefined })} />
                </label>
              </div>
              <div className="rxe-field">
                <span>Flag</span>
                <Chips options={[...FLAGS]} value={item.flag} onPick={(flag) => set({ flag })} />
              </div>
            </>
          )}
          <TeethPicker key={i} ui={ui} value={item.teeth} onChange={(teeth) => set({ teeth })} />
          <SidePicker ui={ui} value={item.side} onChange={(side) => set({ side })} />
          <NoteInput suggest={{ section: "inv", item: item.label }} value={item.note} onSave={(note) => set({ note: note || undefined })} />
        </div>
      )}
    </div>
  );
});
