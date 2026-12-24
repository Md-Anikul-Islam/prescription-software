import { useId, type ReactNode } from "react";
import { BANGLA_FONTS, FONT_FAMILIES } from "../defaults";
import type { BandConfig, BorderLine, BorderStyle, BorderUnit, BoxStyle, ColumnCount, FontUnit, Len, LenUnit, PartStyle, PrintProfileConfig, Sides, TextStyle } from "../types";
import { convertFont, convertLen, FONT_UNITS, fontLimits, LEN_UNITS, UNIT_LABEL, unitMax, unitStep } from "../units";

export type Update = (mutate: (c: PrintProfileConfig) => void) => void;

export function Field({ label, hint, children }: { label: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="pp-field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {hint && <p className="pp-hint">{hint}</p>}
    </div>
  );
}

type NumberProps = {
  id?: string;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  label?: string;
  placeholder?: string;
};

export function NumberInput({
  value,
  onChange,
  min = 0,
  max = 500,
  step = 1,
  unit,
  label,
  id,
  placeholder,
}: NumberProps & { value: number; onChange: (n: number) => void }) {
  return (
    <span className="pp-num">
      <input
        id={id}
        type="number"
        inputMode="decimal"
        aria-label={label}
        placeholder={placeholder}
        value={Number.isFinite(value) ? value : 0}
        min={min}
        max={max}
        step={step}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
        }}
      />
      {unit && <span className="pp-unit">{unit}</span>}
    </span>
  );
}

/** A number that may be left empty ("auto"). */
export function OptNumberInput({
  value,
  onChange,
  min = 0,
  max = 500,
  step = 1,
  label,
  id,
  placeholder = "auto",
}: NumberProps & { value: number | null; onChange: (n: number | null) => void }) {
  return (
    <input
      id={id}
      className="pp-num-input"
      type="number"
      inputMode="decimal"
      aria-label={label}
      placeholder={placeholder}
      value={value ?? ""}
      min={min}
      max={max}
      step={step}
      onChange={(e) => {
        if (e.target.value === "") return onChange(null);
        const n = Number(e.target.value);
        if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
      }}
    />
  );
}

export function UnitSelect<U extends string>({
  value,
  units,
  onChange,
  label,
}: {
  value: U;
  units: readonly U[];
  onChange: (u: U) => void;
  label: string;
}) {
  return (
    <select className="pp-unit-select" aria-label={label} value={value} onChange={(e) => onChange(e.target.value as U)}>
      {units.map((u) => (
        <option key={u} value={u}>
          {UNIT_LABEL[u as LenUnit] ?? u}
        </option>
      ))}
    </select>
  );
}

const ALL_UNITS = LEN_UNITS;

/**
 * A length with its unit. Switching unit converts the number so the size on
 * paper stays the same; `refMm` is what 100% means here.
 */
export function LenInput({
  value,
  onChange,
  refMm,
  maxMm = 300,
  units = ALL_UNITS,
  label,
  id,
  nullable,
}: {
  value: Len | null;
  onChange: (l: Len | null) => void;
  refMm: number;
  maxMm?: number;
  units?: readonly LenUnit[];
  label: string;
  id?: string;
  /** Empty means "auto" (null). */
  nullable?: boolean;
}) {
  const u = value?.u ?? units[0];
  const max = unitMax(u, maxMm);
  const step = unitStep(u);
  return (
    <span className="pp-num">
      {nullable ? (
        <OptNumberInput
          id={id}
          value={value && value.v > 0 ? value.v : null}
          max={max}
          step={step}
          label={label}
          onChange={(n) => onChange(n === null || n === 0 ? null : { v: n, u })}
        />
      ) : (
        <input
          id={id}
          className="pp-num-input"
          type="number"
          inputMode="decimal"
          aria-label={label}
          value={value?.v ?? 0}
          min={0}
          max={max}
          step={step}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (Number.isFinite(n)) onChange({ v: Math.min(max, Math.max(0, n)), u });
          }}
        />
      )}
      <UnitSelect
        value={u}
        units={units}
        label={`${label} unit`}
        onChange={(nu) => {
          if (!value) return onChange(nullable ? null : { v: 0, u: nu });
          onChange({ v: convertLen(value.v, value.u, nu, refMm), u: nu });
        }}
      />
    </span>
  );
}

export function SidesInput({
  legend,
  value,
  onChange,
  wMm,
  hMm,
}: {
  legend: string;
  value: Sides;
  onChange: (s: Sides) => void;
  wMm: number;
  hMm: number;
}) {
  const max = unitMax(value.u, 100);
  const ref = (k: "top" | "right" | "bottom" | "left") => (k === "top" || k === "bottom" ? hMm : wMm);
  return (
    <fieldset className="pp-sides">
      <legend>
        {legend}
        <UnitSelect
          value={value.u}
          units={ALL_UNITS}
          label={`${legend} unit`}
          onChange={(u) =>
            onChange({
              top: convertLen(value.top, value.u, u, ref("top")),
              right: convertLen(value.right, value.u, u, ref("right")),
              bottom: convertLen(value.bottom, value.u, u, ref("bottom")),
              left: convertLen(value.left, value.u, u, ref("left")),
              u,
            })
          }
        />
      </legend>
      {(["top", "right", "bottom", "left"] as const).map((k) => (
        <label key={k}>
          <span>{k[0].toUpperCase() + k.slice(1)}</span>
          <NumberInput
            value={value[k]}
            onChange={(n) => onChange({ ...value, [k]: n })}
            max={max}
            step={unitStep(value.u)}
            unit={UNIT_LABEL[value.u]}
            label={`${legend} ${k}`}
          />
        </label>
      ))}
      {value.u === "pct" && <p className="pp-hint">Top and bottom are a % of the page height; left and right of the page width.</p>}
    </fieldset>
  );
}

export function Segmented<T extends string | number>({
  legend,
  value,
  options,
  onChange,
  compact,
}: {
  legend: string;
  value: T;
  options: { value: T; label: string; title?: string }[];
  onChange: (v: T) => void;
  compact?: boolean;
}) {
  const name = useId();
  return (
    <fieldset className={`pp-seg${compact ? " is-compact" : ""}`}>
      <legend>{legend}</legend>
      <div>
        {options.map((o) => (
          <label key={String(o.value)} className={o.value === value ? "is-on" : ""} title={o.title}>
            <input type="radio" name={name} checked={o.value === value} onChange={() => onChange(o.value)} />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="pp-toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** One labelled row of a style form. */
export function StyleRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="pp-sf-row">
      <span className="pp-sf-label">{label}</span>
      <div className="pp-sf-ctl">{children}</div>
    </div>
  );
}

/** A font size that may be left empty (follows the page), in pt, px or in. Switching unit keeps the size. */
export function FontSizeInput({ size, unit, onChange, name }: { size: number | null; unit: FontUnit; onChange: (size: number | null, unit: FontUnit) => void; name: string }) {
  const [min, max] = fontLimits(unit);
  return (
    <span className="pp-num">
      <OptNumberInput value={size} min={min} max={max} step={unitStep(unit)} label={`Font size (${name})`} placeholder="auto" onChange={(n) => onChange(n, unit)} />
      <UnitSelect<FontUnit> value={unit} units={FONT_UNITS} label={`Font size unit (${name})`} onChange={(u) => onChange(size === null ? null : convertFont(size, unit, u), u)} />
    </span>
  );
}

/**
 * Font, Bangla font, size, bold/italic/underline/capitals, alignment, font colour,
 * highlighter colour and (optionally) width, as labelled rows. Used for section
 * parts and the patient strip.
 */
export function TextStyleControls<T extends TextStyle>({
  value,
  onChange,
  name,
  align,
  width,
  refMm = 100,
  cascade,
  inherit = "Same as page",
}: {
  value: T;
  onChange: (t: T) => void;
  name: string;
  align?: boolean;
  /** Show a width input (parts only). */
  width?: boolean;
  refMm?: number;
  /** A box (section, list): only font, size and colour, the default for what is inside. */
  cascade?: boolean;
  /** What an empty font means here. */
  inherit?: string;
}) {
  const set = (patch: Partial<TextStyle & PartStyle>) => onChange({ ...value, ...patch });
  const flag = (k: "bold" | "italic" | "underline" | "uppercase", label: string, text: ReactNode) => (
    <button
      type="button"
      className={`pp-rte-btn${value[k] ? " is-on" : ""}`}
      aria-pressed={value[k]}
      aria-label={`${label} (${name})`}
      title={label}
      onClick={() => set({ [k]: !value[k] })}
    >
      {text}
    </button>
  );
  return (
    <div className="pp-sf">
      <StyleRow label="Font">
        <select className="pp-input pp-sf-font" value={value.font} onChange={(e) => set({ font: e.target.value })} aria-label={`Font (${name})`}>
          <option value="">{inherit}</option>
          {FONT_FAMILIES.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
        <span className="pp-sf-sub">Bangla</span>
        <select className="pp-input pp-sf-font" value={value.fontBn} onChange={(e) => set({ fontBn: e.target.value })} aria-label={`Bangla font (${name})`}>
          <option value="">{inherit}</option>
          {BANGLA_FONTS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
      </StyleRow>
      <StyleRow label="Size">
        <FontSizeInput name={name} size={value.size} unit={value.sizeUnit} onChange={(size, sizeUnit) => set({ size, sizeUnit })} />
        {!cascade && (
          <span className="pp-style-flags">
            {flag("bold", "Bold", <b>B</b>)}
            {flag("italic", "Italic", <i>I</i>)}
            {flag("underline", "Underline", <u>U</u>)}
            {flag("uppercase", "Capitals", "AA")}
          </span>
        )}
        {align && !cascade && (
          <span className="pp-style-flags">
            {(["left", "center", "right"] as const).map((a) => (
              <button
                key={a}
                type="button"
                className={`pp-rte-btn${value.align === a ? " is-on" : ""}`}
                aria-pressed={value.align === a}
                aria-label={`Align ${a} (${name})`}
                title={`Align ${a}`}
                onClick={() => set({ align: a })}
              >
                <AlignIcon a={a} />
              </button>
            ))}
          </span>
        )}
      </StyleRow>
      <StyleRow label="Colour">
        <span className="pp-sf-sub">Font</span>
        <ColorSwatch label={`Font colour (${name})`} value={value.color} fallback="#111111" onChange={(color) => set({ color })} resetLabel="Default" presets={TEXT_COLORS} />
        {!cascade && (
          <>
            <span className="pp-sf-sub">Highlight</span>
            <ColorSwatch label={`Highlight colour (${name})`} value={value.highlight} fallback="#fff59d" onChange={(highlight) => set({ highlight })} resetLabel="None" presets={HIGHLIGHT_COLORS} />
          </>
        )}
      </StyleRow>
      {width && "width" in value && (
        <StyleRow label="Width">
          <LenInput nullable value={(value as unknown as PartStyle).width} refMm={refMm} label={`Width (${name})`} onChange={(l) => set({ width: l })} />
          <span className="pp-muted">Empty: as wide as the text. Set it to line parts up.</span>
        </StyleRow>
      )}
    </div>
  );
}

function AlignIcon({ a }: { a: "left" | "center" | "right" }) {
  const x = (w: number) => (a === "left" ? 2 : a === "right" ? 14 - w : (16 - w) / 2);
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      {[12, 8, 12, 6].map((w, i) => (
        <rect key={i} x={x(w)} y={2.5 + i * 3.2} width={w} height="1.6" rx="0.6" fill="currentColor" />
      ))}
    </svg>
  );
}

/** Column count, width unit and one width per column (%, mm or px). */
export function ColumnsControl({ band, onChange, refMm }: { band: BandConfig; onChange: (b: BandConfig) => void; refMm: number }) {
  const setColumns = (n: ColumnCount) => {
    // Even split in % when the count changes; mm/px keep what was typed.
    const widths = band.widthUnit === "pct" ? [0, 1, 2].map((i) => (i < n ? Math.round((100 / n) * 10) / 10 : 0)) : band.widths;
    onChange({ ...band, columns: n, widths });
  };
  const pctTotal = band.widths.slice(0, band.columns).reduce((a, b) => a + b, 0);
  return (
    <div className="pp-cols">
      <Segmented
        legend="Columns"
        value={band.columns}
        options={[
          { value: 1, label: "One" },
          { value: 2, label: "Two" },
          { value: 3, label: "Three" },
        ]}
        onChange={setColumns}
      />
      <Segmented
        legend="Width in"
        value={band.widthUnit}
        options={ALL_UNITS.map((u) => ({ value: u, label: UNIT_LABEL[u] }))}
        onChange={(u) =>
          onChange({
            ...band,
            widthUnit: u,
            // % widths are proportions of the row; mm/px are absolute.
            widths: band.widths.map((w) => convertLen(w, band.widthUnit, u, refMm)),
          })
        }
      />
      {band.columns > 1 && (
        <div className="pp-widths">
          {Array.from({ length: band.columns }, (_, i) => (
            <label key={i}>
              <span>Column {i + 1}</span>
              <NumberInput
                value={band.widths[i]}
                max={unitMax(band.widthUnit, 400)}
                step={unitStep(band.widthUnit)}
                unit={UNIT_LABEL[band.widthUnit]}
                label={`Column ${i + 1} width`}
                onChange={(n) => {
                  const widths = [...band.widths];
                  widths[i] = n;
                  onChange({ ...band, widths });
                }}
              />
            </label>
          ))}
          {band.widthUnit === "pct" && Math.round(pctTotal) !== 100 && (
            <p className="pp-hint">Adds up to {Math.round(pctTotal)}%. Widths are scaled to fill the page.</p>
          )}
          {band.widthUnit !== "pct" && <p className="pp-hint">A column set to 0 takes the space left over.</p>}
        </div>
      )}
    </div>
  );
}

const SIDES = ["top", "right", "bottom", "left"] as const;
const ZERO_SIDES: Sides = { top: 0, right: 0, bottom: 0, left: 0, u: "mm" };

/** Four sides that may be left unset (the sheet's own spacing). Typing in any side sets them. */
function BoxSides({ legend, value, onChange, name, refMm }: { legend: string; value: Sides | null; onChange: (s: Sides | null) => void; name: string; refMm: number }) {
  const u = value?.u ?? "mm";
  const max = unitMax(u, 60);
  return (
    <StyleRow label={legend}>
      {SIDES.map((k) => (
        <label key={k} className="pp-box-side">
          <span>{k[0].toUpperCase() + k.slice(1)}</span>
          <input
            className="pp-num-input pp-box-num"
            type="number"
            inputMode="decimal"
            min={0}
            max={max}
            step={unitStep(u)}
            placeholder="–"
            aria-label={`${legend} ${k} (${name})`}
            value={value ? value[k] : ""}
            onChange={(e) => {
              const n = e.target.value === "" ? 0 : Number(e.target.value);
              if (!Number.isFinite(n)) return;
              onChange({ ...(value ?? ZERO_SIDES), [k]: Math.min(max, Math.max(0, n)) });
            }}
          />
        </label>
      ))}
      <UnitSelect<LenUnit>
        value={u}
        units={ALL_UNITS}
        label={`${legend} unit (${name})`}
        onChange={(nu) =>
          onChange(
            value
              ? { top: convertLen(value.top, u, nu, refMm), right: convertLen(value.right, u, nu, refMm), bottom: convertLen(value.bottom, u, nu, refMm), left: convertLen(value.left, u, nu, refMm), u: nu }
              : { ...ZERO_SIDES, u: nu },
          )
        }
      />
      {value && (
        <button type="button" className="pp-link-btn" onClick={() => onChange(null)} aria-label={`Clear ${legend.toLowerCase()} (${name})`}>
          Clear
        </button>
      )}
    </StyleRow>
  );
}

/** A small square with the chosen sides drawn thick. */
function SideIcon({ sides }: { sides: readonly (typeof SIDES)[number][] }) {
  const line = { top: "M3 3H13", right: "M13 3V13", bottom: "M3 13H13", left: "M3 3V13" };
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="3" y="3" width="10" height="10" fill="none" stroke="currentColor" strokeOpacity="0.3" strokeDasharray="1.5 1.5" />
      {sides.map((k) => (
        <path key={k} d={line[k]} stroke="currentColor" strokeWidth="2.2" strokeLinecap="square" />
      ))}
    </svg>
  );
}

const LINES: { value: BorderLine; label: string }[] = [
  { value: "solid", label: "Solid" },
  { value: "dashed", label: "Dashed" },
  { value: "dotted", label: "Dotted" },
  { value: "double", label: "Double" },
];
const BORDER_UNITS: readonly BorderUnit[] = ["px", "pt", "mm", "in"];
const PX_PER: Record<BorderUnit, number> = { px: 1, pt: 4 / 3, mm: 96 / 25.4, in: 96 };
const NEW_BORDER: BorderStyle = { top: false, right: false, bottom: false, left: false, line: "solid", width: 0.75, wu: "px", color: "" };

/** Margin, padding, border (sides, line, width, colour), fill and rounded corners, as labelled rows. */
export function BoxControls({ value, onChange, name, refMm = 100 }: { value: BoxStyle; onChange: (patch: Partial<BoxStyle>) => void; name: string; /** What 100% means (CSS: the column width). */ refMm?: number }) {
  const b = value.border;
  const setBorder = (patch: Partial<BorderStyle>) => {
    const next = { ...(b ?? NEW_BORDER), ...patch };
    onChange({ border: SIDES.some((k) => next[k]) ? next : null });
  };
  const all = !!b && SIDES.every((k) => b[k]);
  return (
    <div className="pp-sf">
      <BoxSides legend="Margin" name={name} refMm={refMm} value={value.margin} onChange={(margin) => onChange({ margin })} />
      <BoxSides legend="Padding" name={name} refMm={refMm} value={value.padding} onChange={(padding) => onChange({ padding })} />
      <StyleRow label="Border">
        <span className="pp-style-flags" role="group" aria-label={`Border sides (${name})`}>
          {SIDES.map((k) => (
            <button
              key={k}
              type="button"
              className={`pp-rte-btn${b?.[k] ? " is-on" : ""}`}
              aria-pressed={!!b?.[k]}
              aria-label={`Border ${k} (${name})`}
              title={`Border ${k}`}
              onClick={() => setBorder({ [k]: !b?.[k] })}
            >
              <SideIcon sides={[k]} />
            </button>
          ))}
          <button
            type="button"
            className={`pp-rte-btn${all ? " is-on" : ""}`}
            aria-pressed={all}
            aria-label={`Border all sides (${name})`}
            title="All sides"
            onClick={() => setBorder({ top: !all, right: !all, bottom: !all, left: !all })}
          >
            <SideIcon sides={SIDES} />
          </button>
        </span>
        {b ? (
          <>
            <select className="pp-input pp-box-line" aria-label={`Border line (${name})`} value={b.line} onChange={(e) => setBorder({ line: e.target.value as BorderLine })}>
              {LINES.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
            <span className="pp-num">
              <input
                className="pp-num-input pp-box-num"
                type="number"
                inputMode="decimal"
                min={0}
                max={8 / PX_PER[b.wu]}
                step={b.wu === "in" ? 0.001 : b.wu === "mm" ? 0.05 : 0.25}
                aria-label={`Border width (${name})`}
                value={b.width}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n) && n > 0) setBorder({ width: n });
                }}
              />
              <UnitSelect<BorderUnit>
                value={b.wu}
                units={BORDER_UNITS}
                label={`Border width unit (${name})`}
                onChange={(wu) => setBorder({ wu, width: Math.round(((b.width * PX_PER[b.wu]) / PX_PER[wu]) * 1000) / 1000 })}
              />
            </span>
            <ColorSwatch label={`Border colour (${name})`} value={b.color} fallback="#111111" onChange={(color) => setBorder({ color })} resetLabel="Text colour" />
          </>
        ) : (
          <span className="pp-muted">Pick the sides to draw</span>
        )}
      </StyleRow>
      <StyleRow label="Fill">
        <ColorSwatch label={`Fill colour (${name})`} value={value.background} fallback="#f2f2f2" onChange={(background) => onChange({ background })} resetLabel="None" presets={FILL_COLORS} />
        <span className="pp-sf-sub">Rounded</span>
        <LenInput nullable value={value.radius} refMm={10} maxMm={20} units={["mm", "px", "in"]} label={`Rounded corners (${name})`} onChange={(radius) => onChange({ radius })} />
      </StyleRow>
    </div>
  );
}

/** One-click colours: the native picker can't pick the colour it opens on, and these are the usual choices. */
export const TEXT_COLORS = ["#111111", "#555555", "#0b5f4b", "#1565c0", "#c62828", "#6a1b9a"];
export const HIGHLIGHT_COLORS = ["#fff59d", "#c8e6c9", "#bbdefb", "#f8bbd0", "#ffe0b2", "#e0e0e0"];
export const FILL_COLORS = ["#f5f5f5", "#eef7f3", "#e8f1fb", "#fdf3e7", "#fdecef", "#fffde7"];

/** A colour picker that may be left unset; `resetLabel` names what unset means. */
export function ColorSwatch({
  label,
  value,
  fallback,
  onChange,
  resetLabel,
  presets,
}: {
  label: string;
  value: string;
  fallback: string;
  onChange: (c: string) => void;
  resetLabel: string;
  presets?: string[];
}) {
  return (
    <span className="pp-style-flags">
      {presets && (
        <span className="pp-presets" role="group" aria-label={`${label}: quick colours`}>
          {presets.map((c) => (
            <button
              key={c}
              type="button"
              className={`pp-preset${value.toLowerCase() === c ? " is-on" : ""}`}
              style={{ background: c }}
              aria-label={`${label}: ${c}`}
              aria-pressed={value.toLowerCase() === c}
              title={c}
              onClick={() => onChange(c)}
            />
          ))}
        </span>
      )}
      <label className={`pp-swatch${value ? "" : " is-unset"}`} title={label}>
        <span style={{ background: value || undefined }} />
        <input type="color" aria-label={label} value={value || fallback} onChange={(e) => onChange(e.target.value)} />
      </label>
      {value ? (
        <button type="button" className="pp-link-btn" onClick={() => onChange("")} title={`Back to ${resetLabel.toLowerCase()}`}>
          {value.toUpperCase()} ×
        </button>
      ) : (
        <span className="pp-muted">{resetLabel}</span>
      )}
    </span>
  );
}
