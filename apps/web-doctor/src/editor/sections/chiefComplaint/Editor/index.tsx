import { observer } from "mobx-react-lite";
import type { TermSection } from "../../../../catalog/search";
import { useLocale } from "../../../../lib/i18n";
import { AddBox } from "../../shared/AddBox";
import { ItemRows } from "../../shared/ItemRows";
import { DurationInput } from "../../shared/PickInput";
import { parseDur } from "../../shared/durations";
import { TeethPicker } from "../../specialties/dentistry/TeethPicker";
import { SIDE_WIDTH, SidePicker } from "../../specialties/SidePicker";
import type { SectionEditorProps } from "../../types";
import { formatChiefComplaint } from "../format";
import { newChiefComplaint } from "../model";
import { CC_COMMON, CC_DURATIONS } from "../suggestions";

/** Catalogue sections suggested here (presets from the platform admin). */
const CATALOG = { sections: ["cc"] as TermSection[] };

/** Chief complaint: type or pick a complaint, then its side, how long and a note in its row. */
export const ChiefComplaintEditor = observer(function ChiefComplaintEditor(props: SectionEditorProps) {
  const { doc, ui } = props;
  const { locale } = useLocale();
  return (
    <div className="rxe-panel-stack">
      <AddBox
        recentKey="cc"
        added={doc.content.cc.map((x) => x.label)}
        catalog={CATALOG}
        common={CC_COMMON}
        placeholder="Type a complaint, e.g. fever, and press Enter"
        dictate={{
          label: "Dictate complaint",
          sttMode: "chrome",
          preferLang: locale === "bn" ? "bn-BD" : "en-US",
        }}
        onAdd={(s) => ui.open("cc", "list", doc.addItem("cc", newChiefComplaint(s.label)))}
      />
      <ItemRows
        {...props}
        format={formatChiefComplaint}
        listKey="cc"
        heads={{ name: "Complaint", cells: [["Side", SIDE_WIDTH], ["How long", 112]] }}
        row={(i) => {
          const item = doc.content.cc[i];
          return {
            label: item.label,
            fields: (
              <>
                <SidePicker value={item.side} onChange={(v) => doc.updateItem("cc", i, { side: v })} />
                <DurationInput
                  value={item.duration && `${item.duration.value}${item.duration.unit}`}
                  presets={CC_DURATIONS}
                  onPick={(v) => doc.updateItem("cc", i, { duration: parseDur(v) })}
                />
              </>
            ),
            note: { section: "cc", item: item.label, value: item.note, onSave: (note) => doc.updateItem("cc", i, { note: note || undefined }) },
            below: <TeethPicker ui={ui} value={item.teeth} onChange={(teeth) => doc.updateItem("cc", i, { teeth })} />,
          };
        }}
      />
    </div>
  );
});
