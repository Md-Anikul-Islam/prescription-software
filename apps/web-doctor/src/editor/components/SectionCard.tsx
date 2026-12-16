import { observer } from "mobx-react-lite";
import { formatSection, type PadLine } from "../format";
import { getSection, type SectionKey } from "../sections";
import { useEditor } from "../store/context";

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
        <span className="rxe-shortcut" aria-hidden="true">
          Alt {def.shortcut}
        </span>
        <button
          type="button"
          className="rxe-plus"
          aria-keyshortcuts={`Alt+${def.shortcut}`}
          title={`Add to ${def.title} (Alt ${def.shortcut})`}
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
                  highlighted={ui.isHighlighted(sectionKey, line.index)}
                  onOpen={() => ui.open(sectionKey, "list", line.index)}
                />
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  );
});

function PadLineButton({
  line,
  highlighted,
  onOpen,
}: {
  line: PadLine;
  highlighted: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      className={`rxe-line${line.num ? " has-num" : ""}${highlighted ? " is-highlighted" : ""}`}
      onClick={onOpen}
    >
      {line.num != null && <span className="rxe-line-num">{line.num}</span>}
      <span className="rxe-line-main">
        <span className={`rxe-line-text${line.num ? " is-strong" : ""}`}>{line.text}</span>
        {line.sub?.map((s, i) => (
          <span key={i} className={`rxe-line-sub is-${s.kind}`} lang={s.kind === "sig" ? "bn" : undefined}>
            {s.text}
          </span>
        ))}
      </span>
      {line.aside && <span className={`rxe-aside tone-${line.aside.tone}`}>{line.aside.text}</span>}
    </button>
  );
}
