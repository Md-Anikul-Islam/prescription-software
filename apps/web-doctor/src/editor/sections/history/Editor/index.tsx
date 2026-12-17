import { observer } from "mobx-react-lite";
import { useState } from "react";
import type { TermSection } from "../../../../catalog/search";
import { useLocale } from "../../../../lib/i18n";
import { AddBox } from "../../shared/AddBox";
import { FieldInputs } from "../../shared/FieldInputs";
import { ItemRows } from "../../shared/ItemRows";
import { NoteInput } from "../../shared/NoteInput";
import type { HxSubType, SectionEditorProps } from "../../types";
import { formatHistory } from "../format";
import { HX_SUBTYPES } from "../meta";
import { historyCounts, newHistoryItem } from "../model";
import { HX_COMMON } from "../suggestions";
import { SubTypeChips } from "./SubTypeChips";

/** Catalogue sections suggested here (presets from the platform admin). */
const CATALOG = { sections: ["hx"] as TermSection[] };

/** History: pick the type (medical, drug, family…), type or pick an entry, fill its fields. */
export const HistoryEditor = observer(function HistoryEditor(props: SectionEditorProps) {
  const { doc, ui } = props;
  const { locale } = useLocale();
  const i = ui.active?.itemIndex;
  const item = i != null && i >= 0 ? doc.content.hx[i] : undefined;
  const [picked, setSubType] = useState<HxSubType>(item?.subType ?? "medical");
  // The open item's type wins, so clicking an item shows its own fields.
  const subType = item?.subType ?? picked;
  const sub = HX_SUBTYPES.find((s) => s.key === subType);
  return (
    <div className="rxe-panel-stack">
      <SubTypeChips
        value={subType}
        counts={historyCounts(doc.content)}
        onChange={(t) => {
          setSubType(t);
          ui.open("hx", "list");
        }}
      />
      <AddBox
        key={subType}
        recentKey={`hx.${subType}`}
        catalog={CATALOG}
        common={HX_COMMON[subType] ?? []}
        placeholder={`Type ${sub?.label.toLowerCase() ?? ""} history and press Enter`}
        dictate={{
          label: "Dictate history",
          sttMode: "clinical",
          preferLang: locale === "bn" ? "bn-BD" : "en-US",
        }}
        onAdd={(s) => ui.open("hx", "list", doc.addItem("hx", newHistoryItem(subType, s.label)))}
      />
      <ItemRows format={formatHistory} listKey="hx" {...props} />
      {item && i != null && (
        <div className="rxe-line-editor">
          <div className="rxe-line-editor-head">
            <strong>{item.label}</strong>
            <span className="rxe-muted">{sub?.label}</span>
          </div>
          <FieldInputs
            fields={sub?.fields ?? []}
            values={item.fields}
            onChange={(k, v) => {
              const fields = { ...item.fields };
              if (v) fields[k] = v;
              else delete fields[k];
              doc.updateItem("hx", i, { fields });
            }}
          />
          <NoteInput value={item.note} onSave={(note) => doc.updateItem("hx", i, { note: note || undefined })} />
        </div>
      )}
    </div>
  );
});
