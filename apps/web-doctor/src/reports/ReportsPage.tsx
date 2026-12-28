import { useEffect, useState } from "react";
import { request } from "../api/client";
import { useAuth } from "../lib/auth";
import { useT } from "../lib/i18n";
import { change, COMPARED, niceMax, NOW, periodLabel, type Unit } from "./labels";
import "./reports.css";

type Counts = { prescriptions: number; patients: number; newPatients: number; appointments: number };
type Row = Counts & { from: string; to: string };
type Named = { name: string; count: number };
type Report = { unit: Unit; today: string; periods: Row[]; now: Row; before: Row; topDiagnoses: Named[]; topMedicines: Named[] };

const METRICS: { key: keyof Counts; label: string }[] = [
  { key: "prescriptions", label: "Prescriptions" },
  { key: "patients", label: "Patients prescribed for" },
  { key: "newPatients", label: "New patients" },
  { key: "appointments", label: "Appointments" },
];
const UNITS: [Unit, string][] = [
  ["day", "Day"],
  ["week", "Week"],
  ["month", "Month"],
];

/** The doctor's basic report: four counts by day, week or month, and what was prescribed most. */
export function ReportsPage() {
  const tr = useT();
  const { session } = useAuth();
  const chambers = session?.chambers ?? [];
  const [unit, setUnit] = useState<Unit>("day");
  const [chamberId, setChamberId] = useState("");
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setError("");
    request<Report>(`/reports/basic?unit=${unit}${chamberId ? `&chamberId=${encodeURIComponent(chamberId)}` : ""}`)
      .then((r) => live && setData(r))
      .catch((e) => live && setError(e instanceof Error ? e.message : "Could not load the report"));
    return () => {
      live = false;
    };
  }, [unit, chamberId, attempt]);

  return (
    <div className="rp">
      <header className="rp-head">
        <h1>{tr("navReports")}</h1>
        {chambers.length > 1 && (
          <select aria-label="Chamber" value={chamberId} onChange={(e) => setChamberId(e.target.value)}>
            <option value="">All chambers</option>
            {chambers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
        <span className="rp-units" role="group" aria-label="Compare by">
          {UNITS.map(([u, label]) => (
            <button key={u} type="button" aria-pressed={unit === u} className={unit === u ? "is-on" : ""} onClick={() => setUnit(u)}>
              {label}
            </button>
          ))}
        </span>
      </header>

      {error && (
        <p className="rp-error" role="alert">
          {error}{" "}
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </p>
      )}
      {!data && !error && <p className="rp-muted">Loading…</p>}

      {data && (
        <>
          <div className="rp-grid">
            {METRICS.map((m) => (
              <Metric key={m.key} label={m.label} data={data} metric={m.key} />
            ))}
          </div>
          <div className="rp-grid">
            <Top title="Most common diagnoses" period={NOW[data.unit]} rows={data.topDiagnoses} />
            <Top title="Most prescribed medicines" period={NOW[data.unit]} rows={data.topMedicines} />
          </div>
          <details className="rp-card rp-numbers">
            <summary>Show the numbers</summary>
            <div className="rp-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{UNITS.find(([u]) => u === data.unit)![1]}</th>
                    {METRICS.map((m) => (
                      <th key={m.key}>{m.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[...data.periods].reverse().map((p) => (
                    <tr key={p.from}>
                      <th scope="row">{periodLabel(data.unit, p.from, p.to)}</th>
                      {METRICS.map((m) => (
                        <td key={m.key}>{p[m.key]}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </div>
  );
}

/** One count: now, against the same days before, and a column for each period. */
function Metric({ label, data, metric }: { label: string; data: Report; metric: keyof Counts }) {
  const [at, setAt] = useState<number | null>(null);
  const { periods, unit } = data;
  const max = niceMax(periods.map((p) => p[metric]));
  const name = (i: number) => periodLabel(unit, periods[i].from, periods[i].to);
  const last = periods.length - 1;
  return (
    <section className="rp-card">
      <h2>{label}</h2>
      <p className="rp-now">
        <strong>{data.now[metric]}</strong>
        <span>
          {NOW[unit]}
          <small>
            {change(data.now[metric], data.before[metric])} {COMPARED[unit]}
          </small>
        </span>
        {at !== null && (
          <span className="rp-tip" role="status">
            {name(at)}
            <b>{periods[at][metric]}</b>
          </span>
        )}
      </p>
      <div className="rp-plot">
        <span className="rp-max">{max}</span>
        <div className="rp-bars" onMouseLeave={() => setAt(null)}>
          {periods.map((p, i) => (
            <button
              key={p.from}
              type="button"
              className={`${i === last ? "is-now" : ""}${at === i ? " is-at" : ""}`}
              aria-label={`${name(i)}: ${p[metric]}`}
              onMouseEnter={() => setAt(i)}
              onFocus={() => setAt(i)}
              onBlur={() => setAt(null)}
              onClick={() => setAt(i)}
            >
              <i style={{ height: `${(p[metric] / max) * 100}%` }} />
            </button>
          ))}
        </div>
        <div className="rp-axis" aria-hidden="true">
          <span>{name(0)}</span>
          <span>{name(last)}</span>
        </div>
      </div>
    </section>
  );
}

function Top({ title, period, rows }: { title: string; period: string; rows: Named[] }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <section className="rp-card">
      <h2>
        {title} <small>{period}</small>
      </h2>
      {rows.length === 0 ? (
        <p className="rp-muted">Nothing yet.</p>
      ) : (
        <ol className="rp-top">
          {rows.map((r) => (
            <li key={r.name}>
              <span title={r.name}>{r.name}</span>
              <span className="rp-hbar">
                <i style={{ width: `${(r.count / max) * 100}%` }} />
              </span>
              <b>{r.count}</b>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
