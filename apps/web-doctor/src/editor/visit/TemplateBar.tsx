import { observer } from "mobx-react-lite";
import { useEffect, useMemo, useRef, useState } from "react";
import { contentForGroup, groupStatus, summary } from "../../groups/apply";
import { markGroupUsed, useDoctorGroups, type DoctorGroup } from "../../groups/store";
import { useToast } from "../../lib/toast";
import { useEditor } from "../store/context";

/**
 * Templates at the top of the editor, before the patient: search and apply a
 * whole-prescription template (Enter), see which are applied and take one
 * back out (×), or create one (from a typed name, or from what is written).
 * Alt+T focuses the search.
 */
export const TemplateBar = observer(function TemplateBar() {
  const { doc, visit } = useEditor();
  const { toast } = useToast();
  const { list } = useDoctorGroups();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const templates = useMemo(() => list.filter((g) => g.section === "all"), [list]);
  const applied = templates.filter((t) => doc.content.groupsApplied.includes(t.id));
  const needle = q.trim().toLowerCase();
  const shown = templates.filter((t) => !needle || `${t.name} ${summary(t.content)}`.toLowerCase().includes(needle)).slice(0, 12);
  const exact = templates.some((t) => t.name.trim().toLowerCase() === needle);

  // Rows: the templates, then "create" actions.
  type Row = { kind: "tpl"; t: DoctorGroup } | { kind: "create" } | { kind: "fromWritten" };
  const rows: Row[] = [
    ...shown.map((t) => ({ kind: "tpl" as const, t })),
    ...(!exact ? [{ kind: "create" as const }] : []),
    ...(doc.hasWriting ? [{ kind: "fromWritten" as const }] : []),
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

  const apply = (t: DoctorGroup, replace = false) => {
    if (replace && !doc.isEmpty && !window.confirm(`Replace what is written now with “${t.name}”? Vitals and report values stay.`)) return;
    const n = doc.applyGroup(t.name, t.content, { replace: replace ? "all" : undefined, groupId: t.id });
    markGroupUsed(t.id);
    toast(n ? `“${t.name}” applied: ${n} item${n === 1 ? "" : "s"}. Undo is in the bottom bar.` : `Everything in “${t.name}” is already written`, n ? "ok" : "info");
    setQ("");
    close();
    inputRef.current?.blur();
  };

  const takeOut = (t: DoctorGroup) => {
    const n = doc.removeGroup(t.name, t.content, t.id);
    toast(`“${t.name}” removed${n ? `: ${n} item${n === 1 ? "" : "s"}` : ""}. Undo is in the bottom bar.`, "ok");
  };

  const run = (r: Row) => {
    if (r.kind === "tpl") apply(r.t);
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
              const st = groupStatus(doc.content, r.t.content);
              const isApplied = doc.content.groupsApplied.includes(r.t.id);
              return (
                <li key={r.t.id} role="option" aria-selected={on} className={`rxe-tplbar-row${on ? " is-active" : ""}`} onMouseEnter={() => setActive(i)} onClick={() => run(r)}>
                  <span className="rxe-tplbar-main">
                    <strong>{r.t.name}</strong>
                    <small className="rxe-muted">
                      {summary(r.t.content)}
                      {r.t.useCount ? ` · used ${r.t.useCount}×` : ""}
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
                        apply(r.t, true);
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
                        visit.openBuilder({ section: "all", id: r.t.id, name: r.t.name, content: r.t.content });
                      }}
                    >
                      Edit
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {applied.length > 0 && (
        <ul className="rxe-tplbar-applied" aria-label="Applied templates">
          {applied.map((t) => (
            <li key={t.id} className="rxe-chip is-on">
              ✓ {t.name}
              <button type="button" className="rxe-chip-x" aria-label={`Remove template ${t.name}`} title="Take this template's items out" onClick={() => takeOut(t)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}

      <span className="rxe-tplbar-spacer" />
      <button type="button" className="rxe-btn" onClick={() => visit.open("templates")}>
        All templates{templates.length ? ` (${templates.length})` : ""}
      </button>
    </div>
  );
});
