import { observer } from "mobx-react-lite";
import type { TermSection } from "../../../../catalog/search";
import { useLocale } from "../../../../lib/i18n";
import { AddBox } from "../../shared/AddBox";
import { Chips } from "../../shared/Chips";
import { ItemRows } from "../../shared/ItemRows";
import { NoteInput } from "../../shared/NoteInput";
import { TeethPicker } from "../../specialties/dentistry/TeethPicker";
import type { SectionEditorProps } from "../../types";
import { formatOnExamination } from "../format";
import { newFinding } from "../model";
import { OE_COMMON, OE_VALUES } from "../suggestions";
import { parseCalcTermId } from "../calc";
import { CalcRow } from "./CalcRow";
import { VitalsGrid } from "./VitalsGrid";

/** Catalogue sections suggested here (presets from the platform admin). */
const CATALOG = { sections: ["oe"] as TermSection[] };

/** On examination: vitals grid, then findings with a value (Anaemia: mild). */
export const OnExaminationEditor = observer(function OnExaminationEditor(props: SectionEditorProps) {
  const { doc, ui } = props;
  const { locale } = useLocale();
  const i = ui.active?.itemIndex;
  const item = i != null && i >= 0 ? doc.content.oe.findings[i] : undefined;
  return (
    <div className="rxe-panel-stack">
      <VitalsGrid {...props} />
      <CalcRow {...props} />
      <AddBox
        recentKey="oe"
        added={doc.content.oe.findings.map((x) => x.label)}
        catalog={CATALOG}
        common={OE_COMMON}
        chipsLabel="Findings"
        autoFocus={false}
        placeholder="Type a finding, e.g. anaemia, and press Enter"
        dictate={{
          label: "Dictate examination",
          sttMode: "chrome",
          preferLang: locale === "bn" ? "bn-BD" : "en-US",
        }}
        onAdd={(s) => ui.open("oe", "list", doc.addItem("oe", newFinding(s.label)))}
      />
      <ItemRows format={formatOnExamination} listKey="oe" {...props} />
      {item && i != null && (
        <div className="rxe-line-editor">
          <div className="rxe-line-editor-head">
            <strong>{item.label}</strong>
          </div>
          {parseCalcTermId(item.termId) ? (
            <p className="rxe-muted">
              {item.value}. Worked out from the vitals; it updates when they change.
            </p>
          ) : (
            <div className="rxe-field">
              <span>Value</span>
              <Chips options={OE_VALUES.map((v) => ({ value: v, label: v }))} value={item.value} onPick={(v) => doc.updateItem("oe", i, { value: v })} />
            </div>
          )}
          <TeethPicker key={i} ui={ui} value={item.teeth} onChange={(teeth) => doc.updateItem("oe", i, { teeth })} />
          <NoteInput suggest={{ section: "oe", item: item.label }} value={item.note} onSave={(note) => doc.updateItem("oe", i, { note: note || undefined })} />
        </div>
      )}
    </div>
  );
});
