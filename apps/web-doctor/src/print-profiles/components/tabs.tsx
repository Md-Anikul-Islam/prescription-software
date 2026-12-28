import { FONT_FAMILIES, PAPER_MM, pageSizeMm } from "../defaults";
import type { BandConfig, FontUnit, PaperSize, PrintProfileConfig } from "../types";
import { convertFont, FONT_UNITS, fontLimits, lenMm, UNIT_LABEL, unitStep } from "../units";
import { contentWidthMm } from "../layout";
import { BoxControls, ColumnsControl, Field, LenInput, NumberInput, Segmented, SidesInput, TextStyleControls, Toggle, UnitSelect, type Update } from "./fields";
import { RichTextEditor } from "./RichTextEditor";

export type TabProps = { cfg: PrintProfileConfig; update: Update };

// ---------------------------------------------------------------------------
// 1. Page
// ---------------------------------------------------------------------------

export function PageTab({ cfg, update, name, onName }: TabProps & { name: string; onName: (n: string) => void }) {
  const p = cfg.page;
  const [w, h] = pageSizeMm(p);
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

      <SidesInput legend="Margin (paper edge to print area)" wMm={w} hMm={h} value={p.margin} onChange={(s) => update((c) => void (c.page.margin = s))} />
      <SidesInput legend="Padding (inside the print area)" wMm={w} hMm={h} value={p.padding} onChange={(s) => update((c) => void (c.page.padding = s))} />

      <div className="pp-row">
        <Field label="Accent colour">
          {(id) => <input id={id} type="color" className="pp-color" value={p.accent} onChange={(e) => update((c) => void (c.page.accent = e.target.value))} />}
        </Field>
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
          {(id) => (
            <span className="pp-num">
              <NumberInput
                id={id}
                value={p.fontSize}
                min={fontLimits(p.fontUnit, 5, 40)[0]}
                max={fontLimits(p.fontUnit, 5, 40)[1]}
                step={unitStep(p.fontUnit)}
                onChange={(n) => update((c) => void (c.page.fontSize = n))}
              />
              <UnitSelect<FontUnit>
                value={p.fontUnit}
                units={FONT_UNITS}
                label="Body text size unit"
                onChange={(u) =>
                  update((c) => {
                    // Keep the same size on paper.
                    c.page.fontSize = convertFont(c.page.fontSize, c.page.fontUnit, u);
                    c.page.fontUnit = u;
                  })
                }
              />
            </span>
          )}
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
  const [, pageH] = pageSizeMm(cfg.page);
  return (
    <div className="pp-tab">
      <Toggle label={`Print a ${title}`} checked={b.enabled} onChange={(v) => set({ ...b, enabled: v })} />
      {cfg.page.mode === "pad" && (
        <p className="pp-hint">Pre-printed pad: the {title} shows faintly in the preview and is not printed. Its height keeps the space.</p>
      )}
      {b.enabled && (
        <>
          <ColumnsControl band={b} onChange={set} refMm={contentWidthMm(cfg)} />
          <div className="pp-row">
            <Field label={cfg.page.mode === "pad" ? "Height" : "Minimum height"} hint={cfg.page.mode === "pad" ? "Blank space kept for your letterhead, exactly this tall" : "Useful to match a pre-printed letterhead"}>
              {(id) => <LenInput id={id} value={b.minHeight} refMm={pageH} maxMm={150} label={cfg.page.mode === "pad" ? "Height" : "Minimum height"} onChange={(l) => set({ ...b, minHeight: l ?? { v: 0, u: "mm" } })} />}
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
                    · {b.widths[i] ? `${b.widths[i]} ${UNIT_LABEL[b.widthUnit]}` : b.widthUnit === "pct" ? "0%" : "rest of the row"}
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
          <div className="pp-style-pair">
            <div>
              <h3 className="pp-subhead">Label style</h3>
              <TextStyleControls name="patient labels" value={pt.label} onChange={(t) => update((c) => void (c.patient.label = t))} />
            </div>
            <div>
              <h3 className="pp-subhead">Value style</h3>
              <TextStyleControls name="patient values" value={pt.value} onChange={(t) => update((c) => void (c.patient.value = t))} />
            </div>
          </div>
          <BarcodeControls cfg={cfg} update={update} />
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

/** The barcode that opens this patient again when it is scanned: place, size, number, spacing and border. */
function BarcodeControls({ cfg, update }: TabProps) {
  const b = cfg.patient.barcode;
  const [w, h] = pageSizeMm(cfg.page);
  const set = (patch: Partial<typeof b>) => update((c) => void Object.assign(c.patient.barcode, patch));
  return (
    <div className="pp-barcode-edit">
      <h3 className="pp-subhead">Barcode</h3>
      <Toggle label="Print the patient's barcode" checked={b.show} onChange={(show) => set({ show })} />
      {b.show && (
        <>
          <p className="pp-hint">Scan it on the Patients page or when booking to open this patient.</p>
          <div className="pp-row">
            <Segmented
              legend="Place"
              value={b.place}
              options={[
                { value: "right", label: "Right" },
                { value: "left", label: "Left" },
                { value: "above", label: "Above" },
                { value: "below", label: "Below" },
              ]}
              onChange={(place) => set({ place })}
            />
            <Field label="Width">{(id) => <LenInput id={id} label="Barcode width" value={b.width} refMm={w} maxMm={150} onChange={(l) => l && set({ width: l })} />}</Field>
            <Field label="Height">{(id) => <LenInput id={id} label="Barcode height" value={b.height} refMm={h} maxMm={50} onChange={(l) => l && set({ height: l })} />}</Field>
          </div>
          {lenMm(b.width, w) < 25 && <p className="pp-hint is-warn">Under 25 mm a phone camera may not read it.</p>}
          <BoxControls name="barcode" value={b} refMm={w} onChange={set} />
          <Toggle label="Number under the bars" checked={b.showText} onChange={(showText) => set({ showText })} />
          {b.showText && <TextStyleControls name="barcode number" align value={b.text} onChange={(text) => set({ text })} />}
        </>
      )}
    </div>
  );
}

export function OrderButtons({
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
