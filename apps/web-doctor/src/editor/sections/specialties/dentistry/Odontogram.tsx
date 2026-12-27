import type { SpecialtySheet } from "../../../content";
import { fdi, findingsAt, type Finding } from "./chart";
import { CHART_ROWS, chartOrder, QUADRANT_NAME, type Quadrant, type ToothSet } from "./teeth";

export type Dentition = ToothSet | "both";

/** The five surfaces of a crown as seen from above; `out` is the cheek side. */
const ZONES = { up: "2,2 28,2 21,9 9,9", down: "2,28 28,28 21,21 9,21", left: "2,2 9,9 9,21 2,28", right: "28,2 21,9 21,21 28,28", mid: "9,9 21,9 21,21 9,21" };

/** Where each surface is drawn: the cheek faces out of the mouth, mesial faces the midline. */
function zoneOf(q: Quadrant): Record<string, keyof typeof ZONES> {
  const upper = q.startsWith("U");
  const right = q.endsWith("R");
  return { B: upper ? "up" : "down", L: upper ? "down" : "up", M: right ? "right" : "left", D: right ? "left" : "right", O: "mid" };
}

/** One tooth: root and crown, coloured by what is charted on it. */
function Tooth({ q, marks }: { q: Quadrant; marks: { finding: Finding; detail: string }[] }) {
  const upper = q.startsWith("U");
  const zones = zoneOf(q);
  const has = (id: string) => marks.find((m) => m.finding.id === id)?.finding;
  const missing = has("missing");
  const surface: Record<string, string> = {};
  for (const { finding, detail } of [...marks].reverse()) if (finding.detail === "surfaces") for (const s of detail || "O") surface[zones[s]] = finding.color;
  const ring = has("crown") ?? has("bridge");
  const root = has("rct") ?? has("implant") ?? has("abscess");
  // Findings with no place of their own on the drawing: a dot each.
  const dots = marks.filter((m) => !m.finding.detail && !["missing", "crown", "bridge", "rct", "implant", "abscess"].includes(m.finding.id)).concat(marks.filter((m) => m.finding.detail === "grade"));
  return (
    <svg viewBox="0 0 30 46" aria-hidden="true">
      <g transform={upper ? "" : "translate(0 46) scale(1 -1)"} opacity={missing ? 0.35 : 1}>
        <path d="M6 15 L10 1.5 L15 9 L20 1.5 L24 15 Z" className="rxe-tooth-line" />
        {root && <path d="M10.5 3.5 L12 14 M19.5 3.5 L18 14" stroke={root.color} strokeWidth="2.4" fill="none" />}
      </g>
      <g transform={`translate(0 ${upper ? 16 : 0})`} opacity={missing ? 0.35 : 1}>
        {(Object.keys(ZONES) as (keyof typeof ZONES)[]).map((z) => (
          <polygon key={z} points={ZONES[z]} className="rxe-tooth-line" style={surface[z] ? { fill: surface[z] } : undefined} />
        ))}
        {ring && <rect x="1" y="1" width="28" height="28" rx="4" fill="none" stroke={ring.color} strokeWidth="2.6" />}
        {dots.slice(0, 4).map((m, i) => (
          <circle key={m.finding.id} cx={6 + i * 6} cy={15} r="2.6" fill={m.finding.color} stroke="#fff" strokeWidth="0.8" />
        ))}
      </g>
      {missing && <path d="M4 6 L26 40 M26 6 L4 40" stroke={missing.color} strokeWidth="2.4" />}
    </svg>
  );
}

/** The mouth as the dentist sees it, with FDI numbers. Click teeth to select them. */
export function Odontogram({ set, sheet, selected, onToggle }: { set: Dentition; sheet: SpecialtySheet; selected: readonly string[]; onToggle: (tooth: string) => void }) {
  return (
    <div className="rxe-odonto">
      {(set === "both" ? (["adult", "baby"] as const) : [set]).map((s) => (
        <div key={s} className={`rxe-odonto-set is-${s}`}>
          {CHART_ROWS.flat().map((q) => (
            <div key={q} role="group" aria-label={QUADRANT_NAME[q]} className={q.startsWith("U") ? "is-upper" : "is-lower"}>
              {chartOrder(q, s).map((n) => {
                const tooth = q + n;
                const marks = findingsAt(sheet, tooth);
                const on = selected.includes(tooth);
                const what = marks.map((m) => [m.finding.label, m.detail].filter(Boolean).join(" ")).join(", ");
                const name = `${fdi(tooth)}, ${QUADRANT_NAME[q]} ${n}${what ? `: ${what}` : ""}`;
                return (
                  <button key={n} type="button" className={on ? "is-on" : ""} aria-pressed={on} aria-label={name} title={name} onClick={() => onToggle(tooth)}>
                    <Tooth q={q} marks={marks} />
                    <span>{fdi(tooth)}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Adult, baby or both sets. */
export function DentitionChips({ value, onChange }: { value: Dentition; onChange: (v: Dentition) => void }) {
  return (
    <div className="rxe-chips" role="radiogroup" aria-label="Teeth">
      {(["adult", "baby", "both"] as const).map((v) => (
        <button key={v} type="button" role="radio" aria-checked={v === value} className={`rxe-chip${v === value ? " is-on" : ""}`} onClick={() => onChange(v)}>
          {v === "adult" ? "Adult" : v === "baby" ? "Baby" : "Mixed"}
        </button>
      ))}
      <small className="rxe-muted">The patient's right is on the left.</small>
    </div>
  );
}

/** Baby teeth up to 5 years, both sets while they change, then adult. */
export const dentitionFor = (ageYears: number | null | undefined): Dentition => (ageYears == null || ageYears > 12 ? "adult" : ageYears < 6 ? "baby" : "both");
