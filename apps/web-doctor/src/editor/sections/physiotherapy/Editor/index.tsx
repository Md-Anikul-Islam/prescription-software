import { observer } from "mobx-react-lite";
import type { TermSection } from "../../../../catalog/search";
import type { PhysioItem } from "../../../content";
import { AddBox } from "../../shared/AddBox";
import { parseDur } from "../../shared/durations";
import { ItemRows } from "../../shared/ItemRows";
import { DurationInput, fixedOptions, PickInput } from "../../shared/PickInput";
import { SidePicker } from "../../specialties/SidePicker";
import type { SectionEditorProps } from "../../types";
import { formatPhysiotherapy } from "../format";
import { newPhysioItem } from "../model";
import { PHYSIO_COMMON, PHYSIO_DOSES, PHYSIO_DURATIONS, PHYSIO_FREQUENCY, PHYSIO_REGIONS } from "../suggestions";

const CATALOG = { sections: ["physio"] as TermSection[] };
const list = (values: string[]) => fixedOptions(values.map((v) => ({ value: v, label: v })));
const REGIONS = list(PHYSIO_REGIONS);
const DOSES = list(PHYSIO_DOSES);
const FREQUENCY = list(PHYSIO_FREQUENCY);

/** Physiotherapy: a therapy or exercise, then where, how much, how often and for how long. */
export const PhysiotherapyEditor = observer(function PhysiotherapyEditor(props: SectionEditorProps) {
  const { doc, ui } = props;
  return (
    <div className="rxe-panel-stack">
      <AddBox
        // The key these were counted under while they were part of the treatment plan.
        recentKey="plan.physio"
        added={doc.content.physio.map((x) => x.label)}
        catalog={CATALOG}
        common={PHYSIO_COMMON}
        placeholder="Type a therapy or exercise, e.g. short wave diathermy, and press Enter"
        onAdd={(s) => ui.open("physio", "list", doc.addItem("physio", newPhysioItem(s.label)))}
      />
      <ItemRows
        {...props}
        format={formatPhysiotherapy}
        listKey="physio"
        row={(i) => {
          const it = doc.content.physio[i];
          const set = (patch: Partial<PhysioItem>) => doc.updateItem("physio", i, patch);
          return {
            label: it.label,
            fields: (
              <>
                <PickInput label="Where" value={it.region} options={REGIONS} free width={100} onPick={(v) => set({ region: v || undefined })} />
                <SidePicker value={it.side} onChange={(side) => set({ side })} />
                <PickInput label="How much" value={it.dose} options={DOSES} free width={150} onPick={(v) => set({ dose: v || undefined })} />
                <PickInput label="How often" value={it.frequency} options={FREQUENCY} free width={118} onPick={(v) => set({ frequency: v || undefined })} />
                <DurationInput value={it.duration && `${it.duration.value}${it.duration.unit}`} presets={PHYSIO_DURATIONS} onPick={(v) => set({ duration: parseDur(v) })} />
              </>
            ),
            note: { section: "plan.physio", item: it.label, value: it.note, onSave: (note) => set({ note: note || undefined }) },
          };
        }}
      />
    </div>
  );
});
