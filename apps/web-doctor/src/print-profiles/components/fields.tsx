import { useId, type ReactNode } from "react";
import { FONT_FAMILIES } from "../defaults";
import type { BandConfig, ColumnCount, FontUnit, Len, LenUnit, PartStyle, PrintProfileConfig, Sides, TextStyle } from "../types";
import { convertLen, UNIT_LABEL, unitMax } from "../units";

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

const ALL_UNITS: readonly LenUnit[] = ["mm", "px", "pct"];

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
  const step = u === "mm" ? 0.5 : 1;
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
            step={value.u === "mm" ? 0.5 : value.u === "pct" ? 0.5 : 1}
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

/**
 * Font, size, weight, slant, underline, capitals, colour and (optionally)
 * alignment and width. Used for section parts and the patient strip.
 */
export function TextStyleControls<T extends TextStyle>({
  value,
  onChange,
  name,
  align,
  width,
  refMm = 100,
}: {
  value: T;
  onChange: (t: T) => void;
  name: string;
  align?: boolean;
  /** Show a width input (parts only). */
  width?: boolean;
  refMm?: number;
}) {
  const set = (patch: Partial<TextStyle & PartStyle>) => onChange({ ...value, ...patch });
  const flag = (k: "bold" | "italic" | "underline" | "uppercase", label: string, text: string) => (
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
    <div className="pp-style">
      <label className="pp-style-cell">
        <span>Font</span>
        <select className="pp-input" value={value.font} onChange={(e) => set({ font: e.target.value })} aria-label={`Font (${name})`}>
          <option value="">Same as page</option>
          {FONT_FAMILIES.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
      </label>
      <label className="pp-style-cell">
        <span>Size</span>
        <span className="pp-num">
          <OptNumberInput value={value.size} min={4} max={96} step={0.5} label={`Size (${name})`} onChange={(n) => set({ size: n })} />
          <UnitSelect<FontUnit> value={value.sizeUnit} units={["pt", "px"]} label={`Size unit (${name})`} onChange={(u) => set({ sizeUnit: u })} />
        </span>
      </label>
      <div className="pp-style-cell">
        <span>Style</span>
        <span className="pp-style-flags">
          {flag("bold", "Bold", "B")}
          {flag("italic", "Italic", "I")}
          {flag("underline", "Underline", "U")}
          {flag("uppercase", "Capitals", "AA")}
        </span>
      </div>
      <div className="pp-style-cell">
        <span>Colour</span>
        <span className="pp-style-flags">
          <label className="pp-rte-color" title="Text colour">
            <span style={{ borderColor: value.color || "#111" }}>A</span>
            <input type="color" aria-label={`Colour (${name})`} value={value.color || "#111111"} onChange={(e) => set({ color: e.target.value })} />
          </label>
          {value.color && (
            <button type="button" className="pp-link-btn" onClick={() => set({ color: "" })}>
              Reset
            </button>
          )}
        </span>
      </div>
      {align && (
        <div className="pp-style-cell">
          <span>Align</span>
          <span className="pp-style-flags">
            {(["left", "center", "right"] as const).map((a) => (
              <button
                key={a}
                type="button"
                className={`pp-rte-btn${value.align === a ? " is-on" : ""}`}
                aria-pressed={value.align === a}
                aria-label={`Align ${a} (${name})`}
                onClick={() => set({ align: a })}
              >
                {a === "left" ? "⟸" : a === "center" ? "⟺" : "⟹"}
              </button>
            ))}
          </span>
        </div>
      )}
      {width && "width" in value && (
        <label className="pp-style-cell">
          <span>Width</span>
          <LenInput
            nullable
            value={(value as unknown as PartStyle).width}
            refMm={refMm}
            label={`Width (${name})`}
            onChange={(l) => set({ width: l })}
          />
        </label>
      )}
    </div>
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
                step={band.widthUnit === "mm" ? 0.5 : 1}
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
