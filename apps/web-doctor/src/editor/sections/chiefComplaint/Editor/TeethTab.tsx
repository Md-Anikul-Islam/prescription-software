import { observer } from "mobx-react-lite";
import { useState } from "react";
import type { TermSection } from "../../../../catalog/search";
import { useEditor } from "../../../store/context";
import { AddBox } from "../../shared/AddBox";
import { fdi } from "../../specialties/dentistry/chart";
import { DentitionChips, dentitionFor, Odontogram } from "../../specialties/dentistry/Odontogram";
import { cleanTeeth, toggleTooth } from "../../specialties/dentistry/teeth";
import { TeethText } from "../../specialties/dentistry/TeethText";
import type { SectionEditorProps } from "../../types";
import { formatChiefComplaint } from "../format";
import { newChiefComplaint } from "../model";

const CATALOG = { sections: ["cc"] as TermSection[] };
const DENTAL_COMPLAINTS = [
  "Toothache", "Sensitivity to cold", "Sensitivity to hot", "Pain on chewing", "Swelling", "Bleeding gum", "Loose tooth", "Broken tooth", "Food impaction", "Missing tooth", "Discoloured tooth", "Bad breath",
].map((label) => ({ label }));
const NOTHING = {};

/** Chief complaint by tooth: click the teeth, then the complaint. More teeth for the same complaint join it. */
export const ComplaintTeethTab = observer(function ComplaintTeethTab({ doc, ui }: SectionEditorProps) {
  const { visit } = useEditor();
  const [teeth, setTeeth] = useState<string[]>([]);
  const [set, setSet] = useState(() => dentitionFor(visit.patient?.ageYears));
  const lines = formatChiefComplaint(doc.content).flatMap((g) => g.lines);
  return (
    <div className="rxe-panel-stack">
      <DentitionChips value={set} onChange={setSet} />
      <Odontogram set={set} sheet={NOTHING} selected={teeth} onToggle={(t) => setTeeth(toggleTooth(teeth, t) ?? [])} />
      <div className="rxe-odonto-pick" aria-live="polite">
        {teeth.length ? (
          <>
            <strong>{teeth.map(fdi).join(", ")}</strong>
            <button type="button" className="rxe-link" onClick={() => setTeeth([])}>
              Clear selection
            </button>
          </>
        ) : (
          <span className="rxe-muted">Click the teeth, then choose the complaint.</span>
        )}
      </div>
      <AddBox
        recentKey="cc"
        added={[]}
        catalog={CATALOG}
        common={DENTAL_COMPLAINTS}
        autoFocus={false}
        placeholder="Type a complaint, e.g. toothache, and press Enter"
        onAdd={(s) => {
          const i = doc.addItem("cc", newChiefComplaint(s.label));
          if (teeth.length) doc.updateItem("cc", i, { teeth: cleanTeeth([...(doc.content.cc[i].teeth ?? []), ...teeth]) });
          setTeeth([]);
        }}
      />
      {lines.length > 0 && (
        <ul className="rxe-odonto-lines" aria-label="Written">
          {lines.map((l) => (
            <li key={l.index}>
              <button type="button" title="Select these teeth" onClick={() => setTeeth([...(doc.content.cc[l.index].teeth ?? [])])}>
                <TeethText text={l.text} />
              </button>
              <button type="button" className="rxe-icon-btn is-remove" aria-label={`Remove ${l.text}`} title="Remove" onClick={() => {
                doc.removeItem("cc", l.index);
                ui.itemRemoved("cc", l.index);
              }}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});
