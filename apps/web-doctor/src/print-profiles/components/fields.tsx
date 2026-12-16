import { useId, type ReactNode } from "react";
import type { BandConfig, ColumnCount, PrintProfileConfig, Sides } from "../types";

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

export function NumberInput({
  id,
  value,
  onChange,
  min = 0,
  max = 500,
  step = 1,
  unit,
  label,
}: {
  id?: string;
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  label?: string;
}) {
  return (
    <span className="pp-num">
      <input
        id={id}
        type="number"
        inputMode="decimal"
        aria-label={label}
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

export function SidesInput({ legend, value, onChange }: { legend: string; value: Sides; onChange: (s: Sides) => void }) {
  return (
    <fieldset className="pp-sides">
      <legend>{legend}</legend>
      {(["top", "right", "bottom", "left"] as const).map((k) => (
        <label key={k}>
          <span>{k[0].toUpperCase() + k.slice(1)}</span>
          <NumberInput value={value[k]} onChange={(n) => onChange({ ...value, [k]: n })} max={100} step={0.5} unit="mm" label={`${legend} ${k}`} />
        </label>
      ))}
    </fieldset>
  );
}

export function Segmented<T extends string | number>({
  legend,
  value,
  options,
  onChange,
}: {
  legend: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className="pp-seg">
      <legend>{legend}</legend>
      <div>
        {options.map((o) => (
          <label key={String(o.value)} className={o.value === value ? "is-on" : ""}>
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

/** Column count, width unit and one width per column (% or mm). */
export function ColumnsControl({ band, onChange }: { band: BandConfig; onChange: (b: BandConfig) => void }) {
  const setColumns = (n: ColumnCount) => {
    // Even split in % when the count changes; mm keeps what was typed.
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
        options={[
          { value: "pct", label: "%" },
          { value: "mm", label: "mm" },
        ]}
        onChange={(u) => onChange({ ...band, widthUnit: u })}
      />
      {band.columns > 1 && (
        <div className="pp-widths">
          {Array.from({ length: band.columns }, (_, i) => (
            <label key={i}>
              <span>Column {i + 1}</span>
              <NumberInput
                value={band.widths[i]}
                max={band.widthUnit === "pct" ? 100 : 400}
                step={band.widthUnit === "pct" ? 1 : 0.5}
                unit={band.widthUnit === "pct" ? "%" : "mm"}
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
          {band.widthUnit === "mm" && <p className="pp-hint">A column set to 0 mm takes the space left over.</p>}
        </div>
      )}
    </div>
  );
}
