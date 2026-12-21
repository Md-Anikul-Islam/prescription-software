import { observer } from "mobx-react-lite";
import { NoteInput } from "../../shared/NoteInput";
import type { SectionEditorProps } from "../../types";
import { FormEditor } from "../forms/FormEditor";
import { formSheet } from "../forms/lines";
import type { FormBlock } from "../forms/types";
import { ENT_DIAGRAMS, type EntDiagramId } from "./diagrams";
import { entExam, septumOf, toggleSeptum } from "./exam";

const DRUMS: [string, EntDiagramId][] = [["Both", "drumBoth"], ["Left", "drumLeft"], ["Right", "drumRight"]];
const SINGLE: Record<string, EntDiagramId> = { larynx: "larynx", tonsils: "tonsils", thyroid: "thyroid" };

/** ENT examination: pick the diagrams that should print, and write a note for each part. */
export const EntExamEditor = observer(function EntExamEditor(props: SectionEditorProps) {
  const { doc } = props;
  const sheet = formSheet(doc.content, entExam);
  const set = (id: string, v: string) => doc.setSpecialtyField(entExam.id, id, v);
  const block = (b: FormBlock) => {
    const options: { id: EntDiagramId; text: string; on: boolean; toggle: () => void }[] =
      b.id === "septum"
        ? b.fields[0].options!.map((o) => ({ id: o as EntDiagramId, text: o, on: septumOf(sheet).includes(o), toggle: () => set("septum", toggleSeptum(sheet, o)) }))
        : b.id === "drum"
          ? DRUMS.map(([v, id]) => ({ id, text: v, on: sheet.drum === v, toggle: () => set("drum", sheet.drum === v ? "" : v) }))
          : [{ id: SINGLE[b.id], text: "Print diagram", on: !!sheet[b.id], toggle: () => set(b.id, sheet[b.id] ? "" : "Show") }];
    return (
      <>
        <div className="rxe-diagrams">
          {options.map((o) => (
            <button key={o.id} type="button" className={`rxe-diagram${o.on ? " is-on" : ""}`} aria-pressed={o.on} onClick={o.toggle}>
              {/* Constant markup from diagrams.ts, never user text. */}
              <span dangerouslySetInnerHTML={{ __html: ENT_DIAGRAMS[o.id].svg }} />
              {o.text}
            </button>
          ))}
        </div>
        <NoteInput label="Note" value={sheet[`${b.id}Note`]} placeholder={`${b.title} finding`} onSave={(v) => set(`${b.id}Note`, v)} />
      </>
    );
  };
  return <FormEditor {...props} form={entExam} renderBlock={block} />;
});
