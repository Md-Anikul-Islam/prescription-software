import { observer } from "mobx-react-lite";
import { AddBox } from "../../shared/AddBox";
import { ItemRows } from "../../shared/ItemRows";
import { NoteInput } from "../../shared/NoteInput";
import type { SectionEditorProps } from "../../types";
import { formatAdvice } from "../format";
import { newAdvice } from "../model";
import { ADV_COMMON } from "../suggestions";

/** Advice: search in English, Bangla or Banglish; the Bangla line prints. */
export const AdviceEditor = observer(function AdviceEditor(props: SectionEditorProps) {
  const { doc, ui } = props;
  const i = ui.active?.itemIndex;
  const item = i != null && i >= 0 ? doc.content.adv[i] : undefined;
  return (
    <div className="rxe-panel-stack">
      <AddBox
        recentKey="adv"
        common={ADV_COMMON}
        placeholder="Type advice in Bangla or English and press Enter"
        onAdd={(s) => ui.open("adv", "list", doc.addItem("adv", newAdvice(s.label, s.labelBn)))}
      />
      <ItemRows format={formatAdvice} listKey="adv" {...props} />
      {item && i != null && (
        <div className="rxe-line-editor">
          <NoteInput
            label="Printed text (Bangla)"
            placeholder="Bangla wording; empty prints the English"
            value={item.labelBn}
            onSave={(labelBn) => doc.updateItem("adv", i, { labelBn: labelBn || undefined })}
          />
          <NoteInput label="English" value={item.label} onSave={(label) => label && doc.updateItem("adv", i, { label })} />
        </div>
      )}
    </div>
  );
});
