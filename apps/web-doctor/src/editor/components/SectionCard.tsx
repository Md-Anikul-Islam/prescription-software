import { observer } from "mobx-react-lite";
import { useRef } from "react";
import { formatSection, VITALS_LINE_INDEX, type PadLine } from "../format";
import type { Highlight } from "../content";
import { getSection, type SectionKey } from "../sections";
import { TeethText } from "../sections/specialties/dentistry/TeethText";
import { PadPictures } from "../sections/specialties/pictures/PadPictures";
import { markAt, paint, segsOf } from "../sections/shared/highlight";
import type { LineTable } from "../sections/shared/padFormat";
import { useEditor } from "../store/context";
import { RxLinePopover } from "./RxLinePopover";
import { tabOfLine } from "./tabs";

/**
 * One pad section (FEATURE_PLAN §3.1): title, count, shortcut, the + button,
 * and items that read as they print. Clicking an item opens the editor at it.
 * Observes only its own section, so edits elsewhere don't re-render it.
 */
export const SectionCard = observer(function SectionCard({ sectionKey }: { sectionKey: SectionKey }) {
  const { doc, ui } = useEditor();
  const def = getSection(sectionKey);
  const groups = formatSection(sectionKey, doc.content);
  const count = doc.count(sectionKey);
  const active = ui.isActive(sectionKey);
  const headingId = `rxe-h-${sectionKey}`;

  return (
    <section
      className={`rxe-section${active ? " is-active" : ""}${count === 0 ? " is-empty" : ""}`}
      aria-labelledby={headingId}
      data-section={sectionKey}
    >
      <header className="rxe-section-head">
        <h2 id={headingId} className="rxe-section-title">
          {def.title}
          {count > 0 && <span className="rxe-count">{count}</span>}
        </h2>
        {def.shortcut && (
          <span className="rxe-shortcut" aria-hidden="true">
            Alt {def.shortcut}
          </span>
        )}
        <button
          type="button"
          className="rxe-plus"
          aria-keyshortcuts={def.shortcut ? `Alt+${def.shortcut}` : undefined}
          title={`Add to ${def.title}${def.shortcut ? ` (Alt ${def.shortcut})` : ""}`}
          onClick={() => ui.open(sectionKey, "list")}
        >
          <span aria-hidden="true">+</span>
          <span className="sr-only">Add to {def.title}</span>
        </button>
      </header>

      {count === 0 && (
        <button type="button" className="rxe-empty-line" onClick={() => ui.open(sectionKey, "list")}>
          Click + to add {def.title.toLowerCase()}
        </button>
      )}

      {groups.some((g) => g.lines.length > 0) && (
        <div className="rxe-section-body">
          {groups.map((g, gi) => (
            <div key={g.label ?? gi} className="rxe-group">
              {g.label && <div className="rxe-group-label">{g.label}</div>}
              {g.lines.map((line) => (
                <PadLineButton
                  key={line.index}
                  line={line}
                  marks={markAt(sectionKey, doc.content, line.index)}
                  rxNote={sectionKey === "rx" ? doc.content.rx[line.index]?.note : undefined}
                  highlighted={ui.isHighlighted(sectionKey, line.index)}
                  // A medicine opens in place, under its line (DigitalRx); other sections open their panel.
                  onOpen={() => (sectionKey === "rx" && line.index >= 0 ? ui.openRxLine(line.index) : ui.open(sectionKey, tabOfLine(sectionKey, line.index, doc.content), line.index))}
                  inPlace={sectionKey === "rx" && ui.rxLine === line.index}
                  onRemove={() => {
                    doc.removePadLine(sectionKey, line.index);
                    ui.itemRemoved(sectionKey, line.index);
                  }}
                  removeLabel={removeLabel(sectionKey, line)}
                />
              ))}
            </div>
          ))}
        </div>
      )}
      {sectionKey === "oe" && <PadPictures />}
    </section>
  );
});

/** What the remove button says for a line: the vitals line and follow-up clear, items remove. */
function removeLabel(key: SectionKey, line: PadLine): string {
  if (key === "oe" && line.index === VITALS_LINE_INDEX) return "Clear vitals";
  if (key === "fu") return "Clear follow-up";
  return `Remove ${line.text}`;
}

function PadLineButton({
  line,
  marks,
  rxNote,
  highlighted,
  onOpen,
  inPlace,
  onRemove,
  removeLabel: label,
}: {
  line: PadLine;
  marks?: Highlight;
  /** A medicine's remarks: they read inside its dose line. */
  rxNote?: string;
  highlighted: boolean;
  onOpen: () => void;
  /** This Rx line's card is open in a popover under it. */
  inPlace?: boolean;
  onRemove: () => void;
  removeLabel: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <div className={`rxe-line-row${highlighted ? " is-highlighted" : ""}`}>
    <button
      ref={ref}
      type="button"
      className={`rxe-line${line.num ? " has-num" : ""}${highlighted ? " is-highlighted" : ""}`}
      onClick={onOpen}
    >
      {line.num != null && <span className="rxe-line-num">{line.num}</span>}
      <span className="rxe-line-main">
        {line.table ? <PowerTable table={line.table} /> : <span className={`rxe-line-text${line.num ? " is-strong" : ""}`}><span className={marks?.name ? "rxe-hl" : undefined} style={{ background: marks?.name }}><TeethText text={line.text} /></span></span>}
        {line.sub?.map((s, i) => (
          <span key={i} className={`rxe-line-sub is-${s.kind}`} lang={s.kind === "sig" ? "bn" : undefined}>
            {paint(s.text, s.kind === "note" ? segsOf(s.text, marks, "", s.text) : i === 0 ? segsOf(s.text, { note: marks?.note }, "", rxNote) : undefined).map((x, j) =>
              x.color ? (
                <span key={j} className="rxe-hl" style={{ background: x.color }}>
                  {x.text}
                </span>
              ) : (
                x.text
              ),
            )}
          </span>
        ))}
      </span>
      {line.aside && <span className={`rxe-aside tone-${line.aside.tone}`}>{line.aside.text}</span>}
    </button>
    <button type="button" className="rxe-line-x" aria-label={label} title={label} onClick={onRemove}>
      ✕
    </button>
    {inPlace && <RxLinePopover anchor={ref} index={line.index} />}
    </div>
  );
}

/** A line that reads as a table (glasses). It sits in a button, so it is spans, not a real table; the words are read out. */
function PowerTable({ table }: { table: LineTable }) {
  return (
    <span className="rxe-line-table" style={{ gridTemplateColumns: `auto repeat(${table.heads.length - 1}, 1fr)` }}>
      {[table.heads, ...table.rows].flatMap((r, i) => r.map((cell, j) => <span key={`${i}.${j}`} className={i === 0 || j === 0 ? "is-head" : ""}>{cell}</span>))}
    </span>
  );
}
