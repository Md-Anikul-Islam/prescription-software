import { observer } from "mobx-react-lite";
import type { TermSection } from "../../../../catalog/search";
import { useLocale } from "../../../../lib/i18n";
import { AddBox } from "../../shared/AddBox";
import { Chips } from "../../shared/Chips";
import { ItemRows } from "../../shared/ItemRows";
import { NoteInput } from "../../shared/NoteInput";
import { TeethPicker } from "../../specialties/dentistry/TeethPicker";
import { SidePicker } from "../../specialties/SidePicker";
import type { SectionEditorProps } from "../../types";
import { formatDiagnosis } from "../format";
import { newDiagnosis } from "../model";
import { DX_COMMON } from "../suggestions";

/** Catalogue sections suggested here (presets from the platform admin). */
const CATALOG = { sections: ["dx"] as TermSection[] };

const STATUS = [
  { value: "confirmed", label: "Confirmed" },
  { value: "provisional", label: "Provisional" },
] as const;

/** Diagnosis: search by name or ICD-10 code, provisional or confirmed. */
export const DiagnosisEditor = observer(function DiagnosisEditor(props: SectionEditorProps) {
  const { doc, ui } = props;
  const { locale } = useLocale();
  const i = ui.active?.itemIndex;
  const item = i != null && i >= 0 ? doc.content.dx[i] : undefined;
  return (
    <div className="rxe-panel-stack">
      <AddBox
        recentKey="dx"
        added={doc.content.dx.map((x) => x.label)}
        catalog={CATALOG}
        common={DX_COMMON}
        placeholder="Type a diagnosis or ICD-10 code and press Enter"
        dictate={{
          label: "Dictate diagnosis",
          sttMode: "chrome",
          preferLang: locale === "bn" ? "bn-BD" : "en-US",
        }}
        onAdd={(s) => ui.open("dx", "list", doc.addItem("dx", newDiagnosis(s.label, s.hint)))}
      />
      <ItemRows format={formatDiagnosis} listKey="dx" {...props} />
      {item && i != null && (
        <div className="rxe-line-editor">
          <div className="rxe-line-editor-head">
            <strong>{item.label}</strong>
            {item.code && <span className="rxe-muted">{item.code}</span>}
          </div>
          <div className="rxe-field">
            <span>Status</span>
            <Chips options={[...STATUS]} value={item.status} onPick={(v) => doc.updateItem("dx", i, { status: v ?? "confirmed" })} />
          </div>
          <TeethPicker key={i} ui={ui} value={item.teeth} onChange={(teeth) => doc.updateItem("dx", i, { teeth })} />
          <SidePicker ui={ui} value={item.side} onChange={(side) => doc.updateItem("dx", i, { side })} />
          <NoteInput suggest={{ section: "dx", item: item.label }} value={item.note} onSave={(note) => doc.updateItem("dx", i, { note: note || undefined })} />
        </div>
      )}
    </div>
  );
});
