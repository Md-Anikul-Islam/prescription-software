import { observer } from "mobx-react-lite";
import { useEffect, useState, type FormEvent } from "react";
import { resolveDefaultProfile } from "../../print-profiles/api";
import { onSignal } from "../../lib/realtime";
import { splitNote } from "../../print-profiles/render";
import { customItems } from "../sections/customSections";
import { useEditor } from "../store/context";

/** A list section the doctor made in their print profile (Body → "+ List section"). */
export type ProfileList = { id: string; title: string; column: 0 | 1 };

/**
 * The list sections of the chamber's default print profile, in print order.
 * Items typed into them are saved on the prescription under the section id,
 * so the profile prints them where the doctor placed the section.
 */
export function useProfileLists(chamberId: string | null | undefined): ProfileList[] {
  const [lists, setLists] = useState<ProfileList[]>([]);
  useEffect(() => {
    let live = true;
    let sequence = 0;
    const load = () => {
      const mine = ++sequence;
      void resolveDefaultProfile(chamberId).then((p) => {
        if (!live || mine !== sequence) return;
        const sections = p?.config.body.sections ?? [];
        const two = p?.config.body.columns === 2;
        setLists(sections.filter((s) => s.kind === "list" && s.show).map((s) => ({ id: s.id, title: s.title || "Notes", column: two ? s.column : 0 })));
      });
    };
    load();
    const stop = onSignal(["layout"], load);
    return () => {
      live = false;
      stop();
    };
  }, [chamberId]);
  return lists;
}

/**
 * One of the doctor's own list sections on the pad: items with an optional
 * note, typed as "Item, note" and added with Enter, like they print.
 */
export const ProfileListCard = observer(function ProfileListCard({ list }: { list: ProfileList }) {
  const { doc } = useEditor();
  const [text, setText] = useState("");
  const items = customItems(doc.content, list.id);
  const headingId = `rxe-h-list-${list.id}`;

  const add = (e: FormEvent) => {
    e.preventDefault();
    const [label, note] = splitNote(text.trim());
    if (!label.trim()) return;
    doc.addCustomItem(list.id, label, note);
    setText("");
  };

  return (
    <section className={`rxe-section${items.length === 0 ? " is-empty" : ""}`} aria-labelledby={headingId} data-section={`custom:${list.id}`}>
      <header className="rxe-section-head">
        <h2 id={headingId} className="rxe-section-title">
          {list.title}
          {items.length > 0 && <span className="rxe-count">{items.length}</span>}
        </h2>
      </header>

      {items.length > 0 && (
        <div className="rxe-section-body">
          <div className="rxe-group">
            {items.map((it, i) => (
              <div key={i} className="rxe-line-row">
                <span className="rxe-line">
                  <span className="rxe-line-main">
                    <span className="rxe-line-text">{it.label}</span>
                    {it.note && <span className="rxe-line-sub is-note">{it.note}</span>}
                  </span>
                </span>
                <button
                  type="button"
                  className="rxe-line-x"
                  aria-label={`Remove ${it.label}`}
                  title={`Remove ${it.label}`}
                  onClick={() => doc.removeCustomItem(list.id, i)}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <form className="rxe-search rxe-list-add" onSubmit={add}>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Item, note — press Enter"
          aria-label={`Add to ${list.title}: item, then a comma and a note`}
        />
      </form>
    </section>
  );
});
