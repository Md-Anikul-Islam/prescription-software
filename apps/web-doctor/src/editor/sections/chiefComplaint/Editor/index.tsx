import { observer } from "mobx-react-lite";
import type { TermSection } from "../../../../catalog/search";
import { useLocale } from "../../../../lib/i18n";
import { AddBox } from "../../shared/AddBox";
import { ItemRows } from "../../shared/ItemRows";
import type { SectionEditorProps } from "../../types";
import { formatChiefComplaint } from "../format";
import { newChiefComplaint } from "../model";
import { CC_COMMON } from "../suggestions";
import { ItemEditor } from "./ItemEditor";

/** Catalogue sections suggested here (presets from the platform admin). */
const CATALOG = { sections: ["cc"] as TermSection[] };

/** Chief complaint: type or pick a complaint, then set how long and the side. */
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
      <ItemRows format={formatChiefComplaint} listKey="cc" {...props} />
      <ItemEditor {...props} />
    </div>
  );
});
