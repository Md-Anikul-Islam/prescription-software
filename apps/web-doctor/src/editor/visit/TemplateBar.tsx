import { observer } from "mobx-react-lite";
import { useEffect, useMemo, useRef, useState } from "react";
import { contentForGroup, summary } from "../../groups/apply";
import { searchTemplates } from "../../groups/search";
import type { GroupView } from "../components/groups/GroupCard";
import { sectionLabel, useTemplateActions, useTemplates } from "../components/groups/useTemplates";
import { useEditor } from "../store/context";
import { getOrgPublicCached } from "../../lib/orgControls";

/** Rows shown at once; typing narrows the rest. */
const MAX_ROWS = 30;

/**
 * Templates at the top of the editor, before the patient: search and apply a
 * template (Enter), pick an applied one again to take it back out, edit one,
 * or create one (from a typed name, or from what is written). The groups of
 * every section are templates too; a tag says what each one fills. The
 * layout button is at the right end.
 * Alt+T focuses the search.
 */
export const TemplateBar = observer(function TemplateBar() {
  const { doc, ui, visit } = useEditor();
  const { list: templates } = useTemplates();
  const actions = useTemplateActions();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const needle = q.trim().toLowerCase();
  const matches = useMemo(() => searchTemplates(templates, q, sectionLabel), [templates, q]);
  const shown = matches.slice(0, MAX_ROWS);
  const exact = templates.some((t) => t.section === "all" && t.name.trim().toLowerCase() === needle);

  // Rows: the templates, then "create" actions.
  type Row = { kind: "tpl"; t: GroupView } | { kind: "create" } | { kind: "fromWritten" };
  const itemsOpen = getOrgPublicCached().features.doctorItems !== false;
  const rows: Row[] = [
    ...shown.map((t) => ({ kind: "tpl" as const, t })),
    ...(itemsOpen && !exact ? [{ kind: "create" as const }] : []),
    ...(itemsOpen && doc.hasWriting ? [{ kind: "fromWritten" as const }] : []),
  ];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyT" && !visit.dialog) {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visit]);

  const close = () => {
    setOpen(false);
    setActive(0);
  };

  /** Applies a template; one that is fully applied already is taken back out. */
  const pickTemplate = async (t: GroupView, replace = false) => {
    const st = actions.status(t);
    if (!replace && actions.isApplied(t) && st.written === st.total) actions.takeOut(t);
    else if (!(await actions.apply(t, t.content, replace))) return;
    setQ("");
    close();
    inputRef.current?.blur();
  };

  const run = (r: Row) => {
    if (r.kind === "tpl") pickTemplate(r.t);
    else if (r.kind === "create") visit.openBuilder({ section: "all", name: q.trim() || undefined });
    else visit.openBuilder({ section: "all", name: q.trim() || doc.content.dx[0]?.label, content: contentForGroup(doc.content, "all") });
    if (r.kind !== "tpl") {
      setQ("");
      close();
    }
  };

  return (
    <div className="rxe-tplbar">
      <div className="rxe-tplbar-search">
        <input
          ref={inputRef}
          className="rxe-input"
          type="search"
          role="combobox"
          aria-expanded={open}
          aria-controls="rxe-tplbar-list"
          aria-keyshortcuts="Alt+T"
          value={q}
          placeholder={templates.length ? "Template: search or type a new name  (Alt T)" : "Template: type a name to create your first  (Alt T)"}
          onFocus={() => setOpen(true)}
          onBlur={close}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, rows.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter" && rows[active]) {
              e.preventDefault();
              run(rows[active]);
            } else if (e.key === "Escape") {
              e.stopPropagation();
              close();
              inputRef.current?.blur();
            }
          }}
        />
        {open && rows.length > 0 && (
          <ul id="rxe-tplbar-list" className="rxe-tplbar-list" role="listbox" onMouseDown={(e) => e.preventDefault()}>
            {rows.map((r, i) => {
              const on = i === active;
              if (r.kind !== "tpl") {
                return (
                  <li key={r.kind} role="option" aria-selected={on} className={`rxe-tplbar-row is-action${on ? " is-active" : ""}`} onMouseEnter={() => setActive(i)} onClick={() => run(r)}>
                    {r.kind === "create" ? (q.trim() ? `+ Create template “${q.trim()}”` : "+ New template") : "Save this prescription as a template"}
                  </li>
                );
              }
              const st = actions.status(r.t);
              const isApplied = actions.isApplied(r.t);
              return (
                <li key={r.t.id} role="option" aria-selected={on} className={`rxe-tplbar-row${on ? " is-active" : ""}`} onMouseEnter={() => setActive(i)} onClick={() => run(r)} title={isApplied && st.written === st.total ? "Applied: pick again to take it out" : undefined}>
                  <span className="rxe-tplbar-main">
                    <span className="rxe-tplbar-name">
                      <strong>{r.t.name}</strong>
                      <span className={`rxe-tpl-section${r.t.section === "all" ? " is-all" : ""}`}>{sectionLabel(r.t.section)}</span>
                    </span>
                    <small className="rxe-muted">
                      {summary(r.t.content)}
                      {r.t.useCount ? ` · used ${r.t.useCount}×` : ""}
                      {r.t.owner === "preset" ? " · preset" : ""}
                    </small>
                  </span>
                  {(isApplied || st.written > 0) && (
                    <small className="rxe-gcard-state">{st.written === st.total ? "✓ Applied" : `${st.written} of ${st.total} written`}</small>
                  )}
                  <span className="rxe-tplbar-acts">
                    <button
                      type="button"
                      className="rxe-link"
                      onClick={(e) => {
                        e.stopPropagation();
                        pickTemplate(r.t, true);
                      }}
                    >
                      Replace
                    </button>
                    <button
                      type="button"
                      className="rxe-link"
                      onClick={(e) => {
                        e.stopPropagation();
                        setQ("");
                        close();
                        visit.openBuilder({ section: r.t.section, id: r.t.owner === "mine" ? r.t.id : undefined, name: r.t.name, content: r.t.content });
                      }}
                    >
                      {r.t.owner === "mine" ? "Edit" : "Edit a copy"}
                    </button>
                  </span>
                </li>
              );
            })}
            {matches.length > shown.length && (
              <li className="rxe-tplbar-more rxe-muted" role="presentation">
                {matches.length - shown.length} more: type to narrow the list
              </li>
            )}
          </ul>
        )}
      </div>

      <span className="rxe-tplbar-spacer" />
      <button type="button" className={`rxe-btn${ui.layoutOpen ? " is-on" : ""}`} aria-expanded={ui.layoutOpen} onClick={() => ui.setLayoutOpen(!ui.layoutOpen)}>
        Layout
      </button>
    </div>
  );
});
