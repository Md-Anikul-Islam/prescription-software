import { observer } from "mobx-react-lite";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useEditor } from "../../../store/context";
import { NoteInput } from "../../shared/NoteInput";
import type { SectionEditorProps } from "../../types";
import { DIAGRAMS, type DiagramId } from "../diagrams";
import { blockAt, formSheet } from "../forms/lines";
import { cleared, examPictures, findPictures, markedSvg, markFields, marksOf, MAX_MARK_TEXT, MAX_MARKS, offered, PICTURES, type Mark } from "./pictures";

/** Pictures: tick the ones that should print, then write a note and tap a picture to number places on it. */
export const PicturesEditor = observer(function PicturesEditor({ doc, ui }: SectionEditorProps) {
  const sheet = formSheet(doc.content, examPictures);
  const { own, more } = offered(ui.specialty, sheet, useEditor().specialty);
  const chosen = PICTURES.filter((p) => sheet[p.id]);
  const fromPad = blockAt(examPictures, ui.active?.itemIndex)?.id;
  const root = useRef<HTMLDivElement>(null);
  /** The picture just added, to bring into view. */
  const [added, setAdded] = useState<DiagramId | null>(null);
  const [query, setQuery] = useState("");
  const found = findPictures(query);
  const show = added ?? fromPad;
  useEffect(() => {
    if (show) root.current?.querySelector(`[data-block="${show}"]`)?.scrollIntoView({ block: "nearest" });
  }, [show]);

  const set = (fields: Record<string, string>) => {
    for (const [id, v] of Object.entries(fields)) doc.setSpecialtyField(examPictures.id, id, v);
  };
  const goTo = (id: DiagramId) => root.current?.querySelector(`[data-block="${id}"]`)?.scrollIntoView({ block: "nearest" });
  const add = (id: DiagramId) => {
    set({ [id]: "Show" });
    setAdded(id);
  };
  /** Chosen from the search: it is added, or shown when it is there already. */
  const pick = (id: DiagramId) => {
    if (sheet[id]) goTo(id);
    else add(id);
    setQuery("");
  };
  const choice = ({ id }: { id: DiagramId }) => (
    <button
      key={id}
      type="button"
      className={`rxe-diagram${sheet[id] ? " is-on" : ""}`}
      aria-pressed={!!sheet[id]}
      onClick={() => {
        if (query.trim()) pick(id);
        // A second tap takes off a picture with nothing written; one with a note or marks is removed below.
        else if (sheet[id] && !sheet[`${id}Note`] && !marksOf(sheet, id).length) {
          set(cleared(id));
          setAdded(null);
        } else if (sheet[id]) goTo(id);
        else add(id);
      }}
    >
      {/* Constant markup from drawings.ts and diagrams.ts, never user text. */}
      <span dangerouslySetInnerHTML={{ __html: DIAGRAMS[id].svg }} />
      {DIAGRAMS[id].title}
    </button>
  );

  return (
    <div ref={root} className="rxe-panel-stack">
      <input
        className="rxe-input"
        type="search"
        aria-label="Search pictures"
        placeholder={`Search all ${PICTURES.length} pictures, e.g. knee, heart, eye`}
        autoComplete="off"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (found[0]) pick(found[0].id);
          } else if (e.key === "Escape" && query) {
            // Empty the box first; a second Esc closes the panel.
            e.preventDefault();
            e.stopPropagation();
            e.nativeEvent.stopImmediatePropagation();
            setQuery("");
          }
        }}
      />
      {query.trim() ? (
        found.length ? <div className="rxe-diagrams">{found.map(choice)}</div> : <p className="rxe-form-hint" role="status">No picture found for “{query.trim()}”.</p>
      ) : (
        <>
          <div className="rxe-diagrams">{own.map(choice)}</div>
          <details className="rxe-pic-more">
            <summary>More pictures ({more.length})</summary>
            <div className="rxe-diagrams">{more.map(choice)}</div>
          </details>
        </>
      )}
      {chosen.map(({ id, mm }) => (
        <PictureCard
          key={id}
          id={id}
          mm={mm}
          open={fromPad === id}
          note={sheet[`${id}Note`]}
          marks={marksOf(sheet, id)}
          onNote={(v) => set({ [`${id}Note`]: v })}
          onMarks={(m) => set(markFields(id, m))}
          onRemove={() => {
            set(cleared(id));
            setAdded(null);
          }}
        />
      ))}
    </div>
  );
});

/** Tallest a picture is shown, in px. Its width follows, so the whole box is drawing and a tap is where it looks. */
const MAX_HEIGHT = 340;

function PictureCard({
  id,
  mm,
  open,
  note,
  marks,
  onNote,
  onMarks,
  onRemove,
}: {
  id: DiagramId;
  mm: number;
  open: boolean;
  note: string | undefined;
  marks: Mark[];
  onNote: (v: string) => void;
  onMarks: (m: Mark[]) => void;
  onRemove: () => void;
}) {
  const { title, w, h } = DIAGRAMS[id];
  const list = useRef<HTMLOListElement>(null);
  const [fresh, setFresh] = useState(false);
  const full = marks.length >= MAX_MARKS;
  // A new mark is written at once.
  useEffect(() => {
    if (!fresh) return;
    list.current?.querySelector<HTMLInputElement>("li:last-child input")?.focus();
    setFresh(false);
  }, [fresh]);

  const place = (e: MouseEvent<HTMLButtonElement>) => {
    if (full) return;
    // The drawing itself, not the button with its border.
    const box = e.currentTarget.querySelector("svg")!.getBoundingClientRect();
    // Enter or Space on the picture has no position: the mark goes in the middle.
    const at = e.detail === 0 ? { x: 50, y: 50 } : { x: ((e.clientX - box.left) / box.width) * 100, y: ((e.clientY - box.top) / box.height) * 100 };
    onMarks([...marks, { ...at, text: "" }]);
    setFresh(true);
  };

  return (
    <fieldset data-block={id} className={`rxe-form-block rxe-pic${open ? " is-open" : ""}`}>
      <legend>{title}</legend>
      <button type="button" className="rxe-pic-canvas" style={{ maxWidth: Math.round((MAX_HEIGHT * w) / h) }} aria-label={`${title}: add a mark`} disabled={full} onClick={place}>
        {/* Constant markup and numbers only: markedSvg never takes typed text. */}
        <span dangerouslySetInnerHTML={{ __html: markedSvg(id, marks, mm) }} />
      </button>
      <p className="rxe-form-hint">{full ? `${MAX_MARKS} marks is the most for one picture.` : "Tap the picture to mark a place."}</p>
      {marks.length > 0 && (
        <ol ref={list} className="rxe-pic-marks">
          {marks.map((m, i) => (
            <li key={`${i}:${m.x},${m.y}`}>
              <span className="rxe-pic-num" aria-hidden="true">
                {i + 1}
              </span>
              <MarkInput label={`Mark ${i + 1}`} value={m.text} onSave={(text) => onMarks(marks.map((x, j) => (j === i ? { ...x, text } : x)))} />
              <button type="button" className="rxe-pic-x" aria-label={`Remove mark ${i + 1}`} title={`Remove mark ${i + 1}`} onClick={() => onMarks(marks.filter((_, j) => j !== i))}>
                ✕
              </button>
            </li>
          ))}
        </ol>
      )}
      <NoteInput label="Note" value={note} placeholder={`${title} finding`} onSave={onNote} />
      <div className="rxe-pic-foot">
        {marks.length > 0 && (
          <button type="button" className="rxe-link" onClick={() => onMarks([])}>
            Clear marks
          </button>
        )}
        <button type="button" className="rxe-link" onClick={onRemove}>
          Remove picture
        </button>
      </div>
    </fieldset>
  );
}

/** Saved on every key: leaving this box by tapping the picture again must not lose the words. */
function MarkInput({ label, value, onSave }: { label: string; value: string; onSave: (v: string) => void }) {
  const [text, setText] = useState(value);
  // Spaces at the ends are not saved, so they must not be typed away either.
  useEffect(() => setText((t) => (t.trim() === value ? t : value)), [value]);
  return (
    <input
      className="rxe-input"
      aria-label={label}
      placeholder="What is here, e.g. 40% stenosis"
      maxLength={MAX_MARK_TEXT}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onSave(e.target.value.trim());
      }}
    />
  );
}
