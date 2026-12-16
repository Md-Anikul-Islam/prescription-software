import { builtinSection, BUILTIN_LABELS, FONT_FAMILIES, newId, PAPER_MM } from "../defaults";
import type { BandConfig, BodySection, BuiltinSection, PaperSize, PrintProfileConfig } from "../types";
import { ColumnsControl, Field, NumberInput, Segmented, SidesInput, Toggle, type Update } from "./fields";
import { RichTextEditor } from "./RichTextEditor";

type TabProps = { cfg: PrintProfileConfig; update: Update };

// ---------------------------------------------------------------------------
// 1. Page
// ---------------------------------------------------------------------------

export function PageTab({ cfg, update, name, onName }: TabProps & { name: string; onName: (n: string) => void }) {
  const p = cfg.page;
  return (
    <div className="pp-tab">
      <Field label="Profile name" hint="For example: Dhanmondi, A5 pre-printed pad">
        {(id) => <input id={id} className="pp-input" value={name} maxLength={80} onChange={(e) => onName(e.target.value)} />}
      </Field>

      <Segmented
        legend="Paper"
        value={p.mode}
        options={[
          { value: "blank", label: "Blank page (print everything)" },
          { value: "pad", label: "Pre-printed pad (skip header and footer)" },
        ]}
        onChange={(v) => update((c) => void (c.page.mode = v))}
      />
      {p.mode === "pad" && (
        <p className="pp-hint">
          Header and footer won't print, but their space is kept so the prescription lands below your letterhead. Set the
          header and footer heights on their tabs to match the paper.
        </p>
      )}

      <div className="pp-row">
        <Field label="Size">
          {(id) => (
            <select id={id} className="pp-input" value={p.paper} onChange={(e) => update((c) => void (c.page.paper = e.target.value as PaperSize))}>
              {(Object.keys(PAPER_MM) as (keyof typeof PAPER_MM)[]).map((k) => (
                <option key={k} value={k}>
                  {k} ({PAPER_MM[k][0]} × {PAPER_MM[k][1]} mm)
                </option>
              ))}
              <option value="custom">Custom</option>
            </select>
          )}
        </Field>
        <Segmented
          legend="Orientation"
          value={p.orientation}
          options={[
            { value: "portrait", label: "Portrait" },
            { value: "landscape", label: "Landscape" },
          ]}
          onChange={(v) => update((c) => void (c.page.orientation = v))}
        />
      </div>
      {p.paper === "custom" && (
        <div className="pp-row">
          <Field label="Width">
            {(id) => <NumberInput id={id} value={p.widthMm} min={50} max={500} unit="mm" onChange={(n) => update((c) => void (c.page.widthMm = n))} />}
          </Field>
          <Field label="Height">
            {(id) => <NumberInput id={id} value={p.heightMm} min={50} max={800} unit="mm" onChange={(n) => update((c) => void (c.page.heightMm = n))} />}
          </Field>
        </div>
      )}

      <SidesInput legend="Margin (paper edge to print area)" value={p.margin} onChange={(s) => update((c) => void (c.page.margin = s))} />
      <SidesInput legend="Padding (inside the print area)" value={p.padding} onChange={(s) => update((c) => void (c.page.padding = s))} />

      <div className="pp-row">
        <Field label="Body font">
          {(id) => (
            <select id={id} className="pp-input" value={p.fontFamily} onChange={(e) => update((c) => void (c.page.fontFamily = e.target.value))}>
              {FONT_FAMILIES.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Body text size">
          {(id) => <NumberInput id={id} value={p.fontSizePt} min={6} max={20} step={0.5} unit="pt" onChange={(n) => update((c) => void (c.page.fontSizePt = n))} />}
        </Field>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2 and 5. Header / footer
// ---------------------------------------------------------------------------

export function BandTab({ cfg, update, which }: TabProps & { which: "header" | "footer" }) {
  const b = cfg[which];
  const set = (next: BandConfig) => update((c) => void (c[which] = next));
  const title = which === "header" ? "header" : "footer";
  return (
    <div className="pp-tab">
      <Toggle label={`Print a ${title}`} checked={b.enabled} onChange={(v) => set({ ...b, enabled: v })} />
      {cfg.page.mode === "pad" && (
        <p className="pp-hint">Pre-printed pad: the {title} shows faintly in the preview and is not printed. Its height keeps the space.</p>
      )}
      {b.enabled && (
        <>
          <ColumnsControl band={b} onChange={set} />
          <div className="pp-row">
            <Field label="Minimum height" hint="Useful to match a pre-printed letterhead">
              {(id) => <NumberInput id={id} value={b.minHeightMm} max={150} step={0.5} unit="mm" onChange={(n) => set({ ...b, minHeightMm: n })} />}
            </Field>
            <Toggle label="Divider line" checked={b.divider} onChange={(v) => set({ ...b, divider: v })} />
            {b.divider && (
              <label className="pp-inline">
                Line colour
                <input type="color" value={b.dividerColor} onChange={(e) => set({ ...b, dividerColor: e.target.value })} />
              </label>
            )}
          </div>
          <div className="pp-cells">
            {Array.from({ length: b.columns }, (_, i) => (
              <div key={i} className="pp-cell-editor">
                <h3>
                  Column {i + 1}
                  <span className="pp-muted">
                    {" "}
                    · {b.widths[i] || (b.widthUnit === "mm" ? "auto" : 0)}
                    {b.widths[i] ? (b.widthUnit === "pct" ? "%" : " mm") : ""}
                  </span>
                </h3>
                <RichTextEditor
                  label={`${title} column ${i + 1}`}
                  value={b.cells[i] ?? ""}
                  placeholder="Type, or use Insert field for the doctor name, chamber address…"
                  onChange={(html) => {
                    const cells = [...b.cells];
                    cells[i] = html;
                    set({ ...b, cells });
                  }}
                />
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. Patient
// ---------------------------------------------------------------------------

export function PatientTab({ cfg, update }: TabProps) {
  const pt = cfg.patient;
  const move = (i: number, dir: -1 | 1) =>
    update((c) => {
      const f = c.patient.fields;
      const j = i + dir;
      if (j < 0 || j >= f.length) return;
      [f[i], f[j]] = [f[j], f[i]];
    });
  return (
    <div className="pp-tab">
      <Toggle label="Print the patient section" checked={pt.enabled} onChange={(v) => update((c) => void (c.patient.enabled = v))} />
      {pt.enabled && (
        <>
          <div className="pp-row">
            <Segmented
              legend="Arrange"
              value={pt.layout}
              options={[
                { value: "inline", label: "One line" },
                { value: "grid", label: "Grid" },
              ]}
              onChange={(v) => update((c) => void (c.patient.layout = v))}
            />
            {pt.layout === "grid" && (
              <Segmented
                legend="Per row"
                value={pt.gridColumns}
                options={[
                  { value: 2, label: "2" },
                  { value: 3, label: "3" },
                  { value: 4, label: "4" },
                ]}
                onChange={(v) => update((c) => void (c.patient.gridColumns = v))}
              />
            )}
            <Toggle label="Line under the patient section" checked={pt.divider} onChange={(v) => update((c) => void (c.patient.divider = v))} />
          </div>
          <p className="pp-hint">Tick what to print, rename labels (Bangla is fine), and set the order. An empty value prints as a line to write on.</p>
          <ul className="pp-list-edit">
            {pt.fields.map((f, i) => (
              <li key={f.key} className={f.show ? "" : "is-off"}>
                <input
                  type="checkbox"
                  aria-label={`Show ${f.label}`}
                  checked={f.show}
                  onChange={(e) => update((c) => void (c.patient.fields[i].show = e.target.checked))}
                />
                <input
                  className="pp-input"
                  aria-label={`Label for ${f.key}`}
                  value={f.label}
                  onChange={(e) => update((c) => void (c.patient.fields[i].label = e.target.value))}
                />
                <span className="pp-muted pp-key">{f.key}</span>
                <OrderButtons index={i} count={pt.fields.length} name={f.label} onMove={move} />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. Body
// ---------------------------------------------------------------------------

export function BodyTab({ cfg, update }: TabProps) {
  const b = cfg.body;
  const move = (i: number, dir: -1 | 1) =>
    update((c) => {
      const s = c.body.sections;
      const j = i + dir;
      if (j < 0 || j >= s.length) return;
      [s[i], s[j]] = [s[j], s[i]];
    });
  const missingBuiltins = (Object.keys(BUILTIN_LABELS) as BuiltinSection[]).filter(
    (k) => !b.sections.some((s) => s.kind === "builtin" && s.builtin === k),
  );
  const addCustom = (kind: "text" | "space") =>
    update((c) =>
      c.body.sections.push(
        kind === "text"
          ? { id: newId("txt"), kind, title: "Notes", show: true, column: 1, html: "" }
          : { id: newId("spc"), kind, title: "Notes", show: true, column: 1, heightMm: 20 },
      ),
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
      </div>

      {b.columns === 2 && (
        <div className="pp-split">
          <label htmlFor="pp-split">Column widths</label>
          <div className="pp-split-row">
            <span>Left {b.leftPct}%</span>
            <input
              id="pp-split"
              type="range"
              min={20}
              max={80}
              step={1}
              value={b.leftPct}
              aria-valuetext={`Left ${b.leftPct} percent, right ${100 - b.leftPct} percent`}
              onChange={(e) => update((c) => void (c.body.leftPct = Number(e.target.value)))}
            />
            <span>Right {100 - b.leftPct}%</span>
          </div>
        </div>
      )}

      <p className="pp-hint">Rename any section, choose its column and order, or hide it. Sections with no data are left out when printing.</p>
      <ul className="pp-list-edit">
        {b.sections.map((s, i) => (
          <li key={s.id} className={`pp-section-row${s.show ? "" : " is-off"}`}>
            <input
              type="checkbox"
              aria-label={`Show ${s.title}`}
              checked={s.show}
              onChange={(e) => update((c) => void (c.body.sections[i].show = e.target.checked))}
            />
            <input
              className="pp-input"
              aria-label="Section title"
              value={s.title}
              onChange={(e) => update((c) => void (c.body.sections[i].title = e.target.value))}
            />
            <span className="pp-muted pp-key">{sectionKindLabel(s)}</span>
            {b.columns === 2 && (
              <select
                className="pp-input pp-col-select"
                aria-label={`Column for ${s.title}`}
                value={s.column}
                onChange={(e) => update((c) => void (c.body.sections[i].column = Number(e.target.value) as 0 | 1))}
              >
                <option value={0}>Left</option>
                <option value={1}>Right</option>
              </select>
            )}
            <OrderButtons index={i} count={b.sections.length} name={s.title} onMove={move} />
            {s.kind !== "builtin" && (
              <button
                type="button"
                className="pp-icon-btn"
                aria-label={`Delete ${s.title}`}
                onClick={() => update((c) => void c.body.sections.splice(i, 1))}
              >
                ×
              </button>
            )}
            {s.kind === "text" && (
              <div className="pp-section-extra">
                <RichTextEditor
                  label={`${s.title} text`}
                  value={s.html}
                  minHeight={70}
                  onChange={(html) => update((c) => {
                    const t = c.body.sections[i];
                    if (t.kind === "text") t.html = html;
                  })}
                />
              </div>
            )}
            {s.kind === "space" && (
              <div className="pp-section-extra">
                <label className="pp-inline">
                  Height
                  <NumberInput
                    value={s.heightMm}
                    max={200}
                    unit="mm"
                    label={`${s.title} height`}
                    onChange={(n) => update((c) => {
                      const t = c.body.sections[i];
                      if (t.kind === "space") t.heightMm = n;
                    })}
                  />
                </label>
              </div>
            )}
          </li>
        ))}
      </ul>

      <div className="pp-row">
        <button type="button" className="pp-btn" onClick={() => addCustom("text")}>
          + Text section
        </button>
        <button type="button" className="pp-btn" onClick={() => addCustom("space")}>
          + Blank space to write
        </button>
        {missingBuiltins.map((k) => (
          <button
            key={k}
            type="button"
            className="pp-btn"
            onClick={() => update((c) => void c.body.sections.push(builtinSection(k, 1)))}
          >
            + {BUILTIN_LABELS[k]}
          </button>
        ))}
      </div>
    </div>
  );
}

function sectionKindLabel(s: BodySection): string {
  if (s.kind === "builtin") return `from prescription: ${BUILTIN_LABELS[s.builtin]}`;
  return s.kind === "text" ? "your text" : "blank space";
}

function OrderButtons({
  index,
  count,
  name,
  onMove,
}: {
  index: number;
  count: number;
  name: string;
  onMove: (i: number, dir: -1 | 1) => void;
}) {
  return (
    <span className="pp-order">
      <button type="button" className="pp-icon-btn" aria-label={`Move ${name} up`} disabled={index === 0} onClick={() => onMove(index, -1)}>
        ↑
      </button>
      <button
        type="button"
        className="pp-icon-btn"
        aria-label={`Move ${name} down`}
        disabled={index === count - 1}
        onClick={() => onMove(index, 1)}
      >
        ↓
      </button>
    </span>
  );
}
