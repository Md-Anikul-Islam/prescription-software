import { useEffect, useState, type DragEvent } from "react";
import { customSection, defaultSectionStyle } from "../defaults";
import { columnWidthMm, contentWidthMm, sectionKindLabel } from "../layout";
import { ELEMENT_BASE, ELEMENT_LABELS, partFamily } from "../style";
import type { BodySection, ElementKey, LenUnit } from "../types";
import { convertLen, unitMax, unitStep } from "../units";
import { LenInput, NumberInput, Segmented, Toggle, UnitSelect } from "./fields";
import { SectionDrawer } from "./SectionDrawer";
import { StyleEditor, type StyleTarget } from "./StyleEditor";
import type { TabProps } from "./tabs";

/**
 * Body: one or two columns laid out like the page. Tick = include the section
 * in this profile; Edit opens the section's drawer (title, list style, and the
 * style of each part). "Style for all sections" sets the look every section
 * follows. Sections can be dragged between columns.
 */
export function BodyTab({
  cfg,
  update,
  editingId,
  onEdit,
  onPart,
}: TabProps & { editingId: string | null; onEdit: (id: string | null) => void; onPart: (key: string | null) => void }) {
  const b = cfg.body;
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropCol, setDropCol] = useState<0 | 1 | null>(null);
  const [stylingAll, setStylingAll] = useState(false);
  const editing = editingId ? b.sections.find((s) => s.id === editingId) : undefined;
  const full = contentWidthMm(cfg);

  if (editing) {
    return <SectionDrawer cfg={cfg} update={update} section={editing} onClose={() => onEdit(null)} onPart={onPart} />;
  }
  if (stylingAll) {
    return <AllSectionsStyle cfg={cfg} update={update} onClose={() => setStylingAll(false)} onPart={onPart} />;
  }

  const columnOf = (s: BodySection): 0 | 1 => (b.columns === 1 ? 0 : s.column);
  const inColumn = (c: 0 | 1) => b.sections.filter((s) => columnOf(s) === c);

  /** Moves a section next to another one (or to the end of a column). */
  const place = (id: string, column: 0 | 1, beforeId?: string) =>
    update((c) => {
      const list = c.body.sections;
      const from = list.findIndex((s) => s.id === id);
      if (from < 0) return;
      const [s] = list.splice(from, 1);
      if (c.body.columns === 2) s.column = column;
      let at = beforeId ? list.findIndex((x) => x.id === beforeId) : -1;
      if (at < 0) {
        // After the last section of that column.
        const lastInCol = list.map((x, i) => [x, i] as const).filter(([x]) => (c.body.columns === 1 ? true : x.column === column)).pop();
        at = lastInCol ? lastInCol[1] + 1 : list.length;
      }
      list.splice(at, 0, s);
    });

  const step = (s: BodySection, dir: -1 | 1) => {
    const col = inColumn(columnOf(s));
    const i = col.findIndex((x) => x.id === s.id);
    const other = col[i + dir];
    if (!other) return;
    update((c) => {
      const list = c.body.sections;
      const a = list.findIndex((x) => x.id === s.id);
      const z = list.findIndex((x) => x.id === other.id);
      [list[a], list[z]] = [list[z], list[a]];
    });
  };

  const add = (kind: "text" | "list", column: 0 | 1) => {
    const s = customSection(kind, column);
    update((c) => void c.body.sections.push(s));
    onEdit(s.id);
  };

  const onDrop = (e: DragEvent, column: 0 | 1, beforeId?: string) => {
    e.preventDefault();
    e.stopPropagation();
    const id = e.dataTransfer.getData("text/x-pp-section") || dragId;
    setDragId(null);
    setDropCol(null);
    if (id && id !== beforeId) place(id, column, beforeId);
  };

  const splitPct = b.split.u === "pct" ? b.split.v : Math.round((convertLen(b.split.v, b.split.u, "mm", full) / full) * 100);

  const renderColumn = (c: 0 | 1) => (
    <div
      className={`pp-dcol${dropCol === c ? " is-drop" : ""}`}
      onDragOver={(e) => {
        if (!dragId) return;
        e.preventDefault();
        setDropCol(c);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropCol(null);
      }}
      onDrop={(e) => onDrop(e, c)}
    >
      {b.columns === 2 && (
        <div className="pp-dcol-head">
          {c === 0 ? "Left column" : "Right column"}
          <span className="pp-muted"> · {c === 0 ? splitPct : 100 - splitPct}%</span>
        </div>
      )}
      <ul className="pp-scards">
        {inColumn(c).map((s, i, col) => (
          <li
            key={s.id}
            className={`pp-scard${s.show ? "" : " is-off"}${dragId === s.id ? " is-dragging" : ""}`}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData("text/x-pp-section", s.id);
              e.dataTransfer.effectAllowed = "move";
              setDragId(s.id);
            }}
            onDragEnd={() => {
              setDragId(null);
              setDropCol(null);
            }}
            onDragOver={(e) => {
              if (!dragId) return;
              e.preventDefault();
              setDropCol(c);
            }}
            onDrop={(e) => onDrop(e, c, s.id)}
          >
            <span className="pp-grip" aria-hidden="true" title="Drag to move">
              ⠿
            </span>
            <input
              type="checkbox"
              checked={s.show}
              aria-label={`Include ${s.title || sectionKindLabel(s)} in this profile`}
              title={s.show ? "Included: untick to leave it out of this profile" : "Left out: tick to include"}
              onChange={(e) => update((cfg2) => void (cfg2.body.sections.find((x) => x.id === s.id)!.show = e.target.checked))}
            />
            <button type="button" className="pp-scard-name" onClick={() => onEdit(s.id)}>
              <span className={s.kind === "builtin" && s.builtin === "rx" ? "pp-scard-rx" : ""}>{s.title || "(no title)"}</span>
              <small>{s.show ? sectionKindLabel(s) : "Not in this profile"}</small>
            </button>
            <span className="pp-scard-actions">
              <button type="button" className="pp-icon-btn" aria-label={`Move ${s.title} up`} disabled={i === 0} onClick={() => step(s, -1)}>
                ↑
              </button>
              <button type="button" className="pp-icon-btn" aria-label={`Move ${s.title} down`} disabled={i === col.length - 1} onClick={() => step(s, 1)}>
                ↓
              </button>
              {b.columns === 2 && (
                <button
                  type="button"
                  className="pp-icon-btn"
                  aria-label={`Move ${s.title} to the ${c === 0 ? "right" : "left"} column`}
                  title={`Move to the ${c === 0 ? "right" : "left"} column`}
                  onClick={() => place(s.id, c === 0 ? 1 : 0)}
                >
                  {c === 0 ? "→" : "←"}
                </button>
              )}
              <button type="button" className="pp-btn is-small" onClick={() => onEdit(s.id)}>
                Edit
              </button>
            </span>
          </li>
        ))}
        {inColumn(c).length === 0 && <li className="pp-scard-empty">Drop a section here</li>}
      </ul>
      <div className="pp-dcol-add">
        <button
          type="button"
          className="pp-link-btn"
          title="Items with notes, filled on each prescription like Chief complaint"
          onClick={() => add("list", c)}
        >
          + List section
        </button>
        <button type="button" className="pp-link-btn" onClick={() => add("text", c)}>
          + Text section
        </button>
      </div>
    </div>
  );

  return (
    <div className="pp-tab">
      <div className="pp-row">
        <Segmented
          legend="Columns"
          value={b.columns}
          options={[
            { value: 1, label: "One" },
            { value: 2, label: "Two" },
          ]}
          onChange={(v) => update((c) => void (c.body.columns = v))}
        />
        <Toggle label="Section titles" checked={b.showTitles} onChange={(v) => update((c) => void (c.body.showTitles = v))} />
        {b.columns === 2 && <Toggle label="Line between columns" checked={b.divider} onChange={(v) => update((c) => void (c.body.divider = v))} />}
        {b.columns === 2 && b.divider && (
          <label className="pp-inline">
            Line colour
            <input type="color" value={b.dividerColor} onChange={(e) => update((c) => void (c.body.dividerColor = e.target.value))} />
          </label>
        )}
      </div>

      {b.columns === 2 && (
        <div className="pp-split">
          <div className="pp-split-head">
            <label htmlFor="pp-split">Left column width</label>
            <UnitSelect<LenUnit>
              value={b.split.u}
              units={["pct", "mm", "px", "in"]}
              label="Left column width unit"
              onChange={(u) =>
                update((c) => {
                  const v = convertLen(c.body.split.v, c.body.split.u, u, full);
                  c.body.split = { v: u === "pct" ? Math.min(80, Math.max(20, Math.round(v))) : v, u };
                })
              }
            />
            <span className="pp-split-gap">
              Gap
              <LenInput value={b.gap} refMm={full} maxMm={30} label="Gap between columns" onChange={(l) => update((c) => void (c.body.gap = l ?? { v: 0, u: "mm" }))} />
            </span>
          </div>
          {b.split.u === "pct" ? (
            <div className="pp-split-row">
              <span>Left {b.split.v}%</span>
              <input
                id="pp-split"
                type="range"
                min={20}
                max={80}
                step={1}
                value={b.split.v}
                aria-valuetext={`Left ${b.split.v} percent, right ${100 - b.split.v} percent`}
                onChange={(e) => update((c) => void (c.body.split = { v: Number(e.target.value), u: "pct" }))}
              />
              <span>Right {100 - b.split.v}%</span>
            </div>
          ) : (
            <div className="pp-split-row">
              <NumberInput
                id="pp-split"
                value={b.split.v}
                max={unitMax(b.split.u, 400)}
                step={unitStep(b.split.u)}
                label="Left column width"
                unit={b.split.u}
                onChange={(n) => update((c) => void (c.body.split = { v: n, u: c.body.split.u }))}
              />
              <span className="pp-muted">The right column takes the rest ({Math.max(0, Math.round(full - convertLen(b.split.v, b.split.u, "mm", full)))} mm).</span>
            </div>
          )}
        </div>
      )}

      <div className="pp-row">
        <button type="button" className="pp-btn" onClick={() => setStylingAll(true)}>
          Style for all sections…
        </button>
        <p className="pp-hint pp-grow">Fonts, sizes, colours, spacing and borders of titles, items and notes, once for every section.</p>
      </div>

      <p className="pp-hint">
        Tick a section to include it in this profile. Drag sections between columns (or use the arrows), and use <strong>Edit</strong> to
        set the title, list style and the style of each part. You can also click a section in the preview.
      </p>

      <div className={`pp-dgrid${b.columns === 2 ? " is-two" : ""}`} style={b.columns === 2 ? { gridTemplateColumns: `minmax(230px, ${splitPct}fr) minmax(230px, ${100 - splitPct}fr)` } : undefined}>
        {renderColumn(0)}
        {b.columns === 2 && renderColumn(1)}
      </div>
    </div>
  );
}

const ALL_TARGETS: StyleTarget[] = [
  { key: "section", label: ELEMENT_LABELS.section, kind: "box", hint: "The box around each section. Its font, size and colour are the default for everything in it." },
  { key: "title", label: ELEMENT_LABELS.title, align: true, hint: "Every section heading. ℞ keeps its own symbol font and size unless you reset it in the ℞ section." },
  { key: "list", label: ELEMENT_LABELS.list, kind: "box", hint: "Each list of items or medicines: indent, spacing around it, and the default font for its items." },
  { key: "entity", label: ELEMENT_LABELS.entity, hint: "Each line of a section: complaint, finding, test, diagnosis, advice, medicine name, follow-up date." },
  { key: "note", label: ELEMENT_LABELS.note, hint: "Text after the first comma or colon of a line, e.g. “2 days” in “Chest pain, 2 days”." },
];

/** True when a section changes a part that follows the style for all sections. */
function hasOwnStyle(s: BodySection): boolean {
  const kind = s.kind === "builtin" ? { kind: s.kind, builtin: s.builtin } : { kind: s.kind };
  const seeded = defaultSectionStyle(s.kind, s.kind === "builtin" ? s.builtin : undefined).parts;
  return Object.entries(s.style.parts).some(([k, p]) => partFamily(kind, k) && JSON.stringify(p.style) !== JSON.stringify(seeded[k]?.style ?? {}));
}

/** The look every section follows: section box, title, list, item and note. */
function AllSectionsStyle({ cfg, update, onClose, onPart }: TabProps & { onClose: () => void; onPart: (key: string | null) => void }) {
  const [selected, setSelected] = useState<ElementKey>("title");
  const [hover, setHover] = useState<string | null>(null);
  const style = cfg.body.style;
  const own = cfg.body.sections.filter(hasOwnStyle);
  const marked = hover ?? selected;

  useEffect(() => {
    onPart(marked);
    return () => onPart(null);
  }, [marked, onPart]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const followAll = () => {
    if (!window.confirm(`Clear the style changes made in ${own.map((s) => s.title || "(no title)").join(", ")}, so they follow this style?`)) return;
    update((c) => {
      for (const s of c.body.sections) {
        const kind = s.kind === "builtin" ? { kind: s.kind, builtin: s.builtin } : { kind: s.kind };
        const seeded = defaultSectionStyle(s.kind, s.kind === "builtin" ? s.builtin : undefined).parts;
        for (const [k, p] of Object.entries(s.style.parts)) if (partFamily(kind, k)) p.style = structuredClone(seeded[k]?.style ?? {});
      }
    });
  };

  return (
    <div className="pp-drawer" role="region" aria-labelledby="pp-all-style-title">
      <div className="pp-drawer-head">
        <button type="button" className="pp-link-btn" onClick={onClose}>
          ← All sections
        </button>
        <h2 id="pp-all-style-title">
          Style for all sections <span className="pp-muted">· every section follows it</span>
        </h2>
        <button type="button" className="pp-btn is-primary is-small" onClick={onClose}>
          Done
        </button>
      </div>

      <section className="pp-group">
        <p className="pp-hint">
          Set the font, size, colour, spacing and borders once. A section can still change any part in its own <strong>Edit</strong>; ℞ schedule,
          duration and remarks follow the section’s font.
        </p>
        <StyleEditor
          targets={ALL_TARGETS}
          selected={selected}
          onSelect={(k) => setSelected(k as ElementKey)}
          value={(k) => ({ ...ELEMENT_BASE[k as ElementKey], ...style[k as ElementKey], show: true, width: null })}
          changed={(k) => Object.keys(style[k as ElementKey] ?? {}).length > 0}
          onChange={(k, patch) => update((c) => void (c.body.style[k as ElementKey] = { ...c.body.style[k as ElementKey], ...patch }))}
          onReset={(k) => update((c) => void (c.body.style[k as ElementKey] = {}))}
          resetLabel="Reset"
          onHover={setHover}
          refMm={columnWidthMm(cfg, 0)}
          inheritFont={selected === "section" ? "Same as page" : "Same as section"}
        />
      </section>

      <div className="pp-drawer-foot">
        <span className="pp-muted">
          {own.length ? `${own.length} section${own.length > 1 ? "s" : ""} change${own.length > 1 ? "" : "s"} this style: ${own.map((s) => s.title || "(no title)").join(", ")}` : "Every section follows this style."}
        </span>
        {own.length > 0 && (
          <button type="button" className="pp-btn" onClick={followAll}>
            Make every section follow it
          </button>
        )}
      </div>
    </div>
  );
}
