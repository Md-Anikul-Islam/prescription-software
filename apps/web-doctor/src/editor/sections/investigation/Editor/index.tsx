import { observer } from "mobx-react-lite";
import type { InvItem } from "../../../content";
import { useCatalog } from "../../../../catalog/catalog";
import type { TermSection } from "../../../../catalog/search";
import { useToast } from "../../../../lib/toast";
import { invToHistory, defaultInvTicks } from "../../history/transfer";
import { AddBox } from "../../shared/AddBox";
import { TransferBar } from "../../shared/TransferBar";
import { ItemRows } from "../../shared/ItemRows";
import { NoteInput } from "../../shared/NoteInput";
import { DateCell, fixedOptions, PickInput } from "../../shared/PickInput";
import { todayIso } from "../../shared/padFormat";
import { TeethPicker } from "../../specialties/dentistry/TeethPicker";
import { SidePicker, showsSide } from "../../specialties/SidePicker";
import type { SectionEditorProps } from "../../types";
import { formatInvestigation } from "../format";
import { newInvestigation, reportPatch } from "../model";
import { INV_COMMON } from "../suggestions";

/** Catalogue sections suggested here (presets from the platform admin). */
const CATALOG = { sections: ["inv"] as TermSection[] };

const MODES = fixedOptions([
  { value: "advised", label: "Advise" },
  { value: "report", label: "Has report" },
]);

const FLAGS = fixedOptions([
  { value: "H", label: "High" },
  { value: "L", label: "Low" },
  { value: "N", label: "Normal" },
]);

/** Investigation: advise tests, or write a report the patient brought (result, date, flag). */
export const InvestigationEditor = observer(function InvestigationEditor(props: SectionEditorProps) {
  const { doc, ui } = props;
  const { index } = useCatalog();
  const side = showsSide(ui, doc.content.inv) || doc.content.inv.some((x) => index?.detailsFor("inv", x.label)?.sided);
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
      <ItemRows
        {...props}
        format={formatInvestigation}
        listKey="inv"
        row={(i) => {
          const item = doc.content.inv[i];
          const set = (patch: Partial<InvItem>) => doc.updateItem("inv", i, patch);
          const preset = index?.detailsFor("inv", item.label);
          return {
            label: item.label,
            fields: (
              <>
                <PickInput label="Type" required value={item.mode} options={MODES} onPick={(v) => set(v === "report" ? { mode: "report", date: item.date ?? todayIso() } : { mode: "advised" })} />
                {item.mode === "report" && (
                  <>
                    <NoteInput compact width={84} label="Result" placeholder="Result" value={item.value} onSave={(value) => set(reportPatch(item, { value }, preset))} />
                    <NoteInput compact width={70} label="Unit" placeholder={preset?.unit || "Unit"} value={item.unit} onSave={(unit) => set(reportPatch(item, { unit }, preset))} />
                    <DateCell label="Report date" value={item.date} onChange={(date) => set({ date })} />
                    <PickInput label="Flag" width={84} value={item.flag} options={FLAGS} onPick={(v) => set({ flag: (v || undefined) as InvItem["flag"] })} />
                  </>
                )}
                {side && <SidePicker value={item.side} onChange={(v) => set({ side: v })} />}
              </>
            ),
            note: { section: "inv", item: item.label, value: item.note, onSave: (note) => set({ note: note || undefined }) },
            below: <TeethPicker ui={ui} value={item.teeth} onChange={(teeth) => set({ teeth })} />,
          };
        }}
      />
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
    </div>
  );
});
