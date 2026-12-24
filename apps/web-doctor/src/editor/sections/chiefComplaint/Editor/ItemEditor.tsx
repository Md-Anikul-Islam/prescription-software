import { observer } from "mobx-react-lite";
import type { CcItem } from "../../../content";
import { Chips } from "../../shared/Chips";
import { NoteInput } from "../../shared/NoteInput";
import { TeethPicker } from "../../specialties/dentistry/TeethPicker";
import { SIDES } from "../../specialties/SidePicker";
import type { SectionEditorProps } from "../../types";
import { CC_DURATIONS } from "../suggestions";

/** Fields of the selected complaint: teeth (dentist), how long, side, note. */
export const ItemEditor = observer(function ItemEditor({ doc, ui }: SectionEditorProps) {
  const i = ui.active?.itemIndex;
  const item = i != null && i >= 0 ? doc.content.cc[i] : undefined;
  if (!item || i == null) return null;
  const set = (patch: Partial<CcItem>) => doc.updateItem("cc", i, patch);
  const durKey = item.duration ? `${item.duration.value}${item.duration.unit}` : undefined;
  return (
    <div className="rxe-line-editor">
      <div className="rxe-line-editor-head">
        <strong>{item.label}</strong>
      </div>
      <TeethPicker key={i} ui={ui} value={item.teeth} onChange={(teeth) => set({ teeth })} />
      <div className="rxe-field">
        <span>For how long</span>
        <Chips
          options={CC_DURATIONS.map((d) => ({ value: `${d.value}${d.unit}`, label: d.label }))}
          value={durKey}
          onPick={(v) => {
            const d = CC_DURATIONS.find((x) => `${x.value}${x.unit}` === v);
            set({ duration: d ? { value: d.value, unit: d.unit } : undefined });
          }}
        />
      </div>
      <div className="rxe-field">
        <span>Side</span>
        <Chips options={SIDES} value={item.side} onPick={(v) => set({ side: v })} />
      </div>
      <NoteInput suggest={{ section: "cc", item: item.label }} value={item.note} onSave={(note) => set({ note: note || undefined })} />
    </div>
  );
});
