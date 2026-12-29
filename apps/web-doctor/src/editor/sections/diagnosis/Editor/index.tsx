import { observer } from "mobx-react-lite";
import { useCatalog } from "../../../../catalog/catalog";
import type { DxItem } from "../../../content";
import type { TermSection } from "../../../../catalog/search";
import { useLocale } from "../../../../lib/i18n";
import { AddBox } from "../../shared/AddBox";
import { ItemRows } from "../../shared/ItemRows";
import { fixedOptions, PickInput } from "../../shared/PickInput";
import { TeethPicker } from "../../specialties/dentistry/TeethPicker";
import { SIDE_WIDTH, SidePicker, showsSide } from "../../specialties/SidePicker";
import type { SectionEditorProps } from "../../types";
import { formatDiagnosis } from "../format";
import { newDiagnosis } from "../model";
import { DX_COMMON } from "../suggestions";

/** Catalogue sections suggested here (presets from the platform admin). */
const CATALOG = { sections: ["dx"] as TermSection[] };

const STATUS = fixedOptions([
  { value: "confirmed", label: "Confirmed" },
  { value: "provisional", label: "Provisional" },
]);

/** Diagnosis: search by name or ICD-10 code, provisional or confirmed. */
export const DiagnosisEditor = observer(function DiagnosisEditor(props: SectionEditorProps) {
  const { doc, ui } = props;
  const { locale } = useLocale();
  const { index } = useCatalog();
  const side = showsSide(ui, doc.content.dx) || doc.content.dx.some((x) => index?.detailsFor("dx", x.label)?.sided);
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
      <ItemRows
        {...props}
        format={formatDiagnosis}
        listKey="dx"
        heads={{ name: "Diagnosis", cells: [["Status", 112], ...(side ? [["Side", SIDE_WIDTH] as [string, number]] : [])] }}
        row={(i) => {
          const item = doc.content.dx[i];
          return {
            label: item.label,
            sub: item.code,
            fields: (
              <>
                <PickInput label="Status" required value={item.status} options={STATUS} onPick={(v) => doc.updateItem("dx", i, { status: v as DxItem["status"] })} />
                {side && <SidePicker value={item.side} onChange={(v) => doc.updateItem("dx", i, { side: v })} />}
              </>
            ),
            note: { section: "dx", item: item.label, value: item.note, onSave: (note) => doc.updateItem("dx", i, { note: note || undefined }) },
            below: <TeethPicker ui={ui} value={item.teeth} onChange={(teeth) => doc.updateItem("dx", i, { teeth })} />,
          };
        }}
      />
    </div>
  );
});
