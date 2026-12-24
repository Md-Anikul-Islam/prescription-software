import { observer } from "mobx-react-lite";
import { useCatalog } from "../../../../catalog/catalog";
import type { TermSection } from "../../../../catalog/search";
import { AddBox } from "../../shared/AddBox";
import { ItemRows } from "../../shared/ItemRows";
import { NoteInput } from "../../shared/NoteInput";
import type { SectionEditorProps } from "../../types";
import { formatAdvice } from "../format";
import { newAdvice } from "../model";
import { ADV_COMMON } from "../suggestions";
import { DictateAdvice } from "./DictateAdvice";

/** Catalogue sections suggested here (presets from the platform admin). */
const CATALOG = { sections: ["adv"] as TermSection[] };

/** Advice: search in English, Bangla or Banglish; the Bangla line prints. */
export const AdviceEditor = observer(function AdviceEditor(props: SectionEditorProps) {
  const { doc, ui } = props;
  const i = ui.active?.itemIndex;
  const item = i != null && i >= 0 ? doc.content.adv[i] : undefined;
  return (
    <div className="rxe-panel-stack">
      <AddBox
        recentKey="adv"
        added={doc.content.adv.map((x) => x.label)}
        catalog={CATALOG}
        common={ADV_COMMON}
        placeholder="Type advice in Bangla or English and press Enter"
        onAdd={(s) => ui.open("adv", "list", doc.addItem("adv", newAdvice(s.label, s.labelBn)))}
      />
      <DictateAdvice {...props} />
      <AdviceGroups {...props} />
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

/** Preset advice sets (e.g. "Advices (OSA)"): one click adds every line. */
const AdviceGroups = observer(function AdviceGroups({ doc }: SectionEditorProps) {
  const { index } = useCatalog();
  const groups = index?.groupsFor("adv", 12) ?? [];
  if (!groups.length) return null;
  return (
    <div className="rxe-quick">
      <span className="rxe-quick-label">Advice sets</span>
      <div className="rxe-chips">
        {groups.map((g) => (
          <button
            key={g.id}
            type="button"
            className="rxe-chip"
            title={g.items.map((i) => i.label).join("\n")}
            onClick={() => {
              for (const it of g.items) doc.addItem("adv", newAdvice(it.label, it.labelBn !== it.label ? it.labelBn : undefined));
            }}
          >
            + {g.name} <span className="rxe-chip-count">{g.items.length}</span>
          </button>
        ))}
      </div>
    </div>
  );
});
