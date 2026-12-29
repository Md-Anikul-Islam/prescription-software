import { useMemo } from "react";
import type { PatientChart } from "../api/client";
import { legacyText } from "../editor/visit/output";
import { contentAsWritten, shortDate } from "../editor/visit/pastVisit";
import { summaryDays, testGrid, type TestRow } from "./summary";
import { dayOf, labRows } from "./timeline";

const day = (d: string) => shortDate(`${d}T00:00:00`);
const FLAG = { high: "H", low: "L", critical: "!", "": "" } as const;
const FLAG_WORD = { high: "High", low: "Low", critical: "Critical", "": "" } as const;

/** Complaints, diagnoses and investigations by date, and how test results moved. */
export function SummaryTab({ chart }: { chart: PatientChart }) {
  const days = useMemo(
    () =>
      summaryDays(
        chart.prescriptions.map((rx) => {
          const on = dayOf(rx.authoredOn);
          const t = legacyText(contentAsWritten(rx), on);
          return { day: on, complaints: t.chiefComplaint.split("\n"), diagnoses: t.diagnosis.split("\n"), investigations: t.investigations };
        }),
      ),
    [chart],
  );
  const grid = useMemo(() => testGrid(labRows(chart), dayOf), [chart]);

  return (
    <div className="pt-pane">
      {days.length === 0 ? (
        <p className="pt-empty">No prescriptions yet.</p>
      ) : (
        <div className="pt-scroll">
          <table className="pt-sum">
            <thead>
              <tr>
                <th>Date</th>
                <th>Chief complaints</th>
                <th>Diagnosis</th>
                <th>Investigations</th>
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr key={d.day}>
                  <th scope="row">{day(d.day)}</th>
                  <Cell label="Chief complaints" items={d.complaints} />
                  <Cell label="Diagnosis" items={d.diagnoses} strong />
                  <Cell label="Investigations" items={d.investigations} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 className="pt-sub">Investigation results</h2>
      {grid.tests.length === 0 ? (
        <p className="pt-empty">No test results recorded yet.</p>
      ) : (
        <div className="pt-scroll">
          <table className="pt-sum pt-grid">
            <thead>
              <tr>
                <th>Test</th>
                <th>Trend</th>
                {grid.days.map((d) => (
                  <th key={d}>{day(d)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {grid.tests.map((t) => (
                <tr key={t.name}>
                  <th scope="row">
                    {t.name}
                    {t.unit && <small>{t.unit}</small>}
                  </th>
                  <td>
                    <Trend t={t} />
                  </td>
                  {grid.days.map((d) => {
                    const c = t.cells[d];
                    return (
                      <td key={d} className={c?.flag ? `is-flag is-${c.flag}` : ""}>
                        {c && (
                          <>
                            {c.value}
                            {c.unit !== t.unit && c.unit && ` ${c.unit}`}
                            {c.flag && (
                              <abbr title={FLAG_WORD[c.flag]} aria-label={FLAG_WORD[c.flag]}>
                                {FLAG[c.flag]}
                              </abbr>
                            )}
                          </>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const Cell = ({ label, items, strong }: { label: string; items: string[]; strong?: boolean }) => (
  <td data-label={label}>{items.length ? <ul className={strong ? "is-strong" : ""}>{items.map((x) => <li key={x}>{x}</li>)}</ul> : <span className="pt-muted">—</span>}</td>
);

const W = 76;
const H = 24;

/** A small line of the results over time; its numbers are the cells beside it. */
function Trend({ t }: { t: TestRow }) {
  const p = t.points;
  if (p.length < 2) return null;
  const values = p.map((x) => x.value);
  const min = Math.min(...values);
  const range = Math.max(...values) - min;
  const t0 = Date.parse(p[0].day);
  const span = Date.parse(p[p.length - 1].day) - t0 || 1;
  const x = (d: string) => 4 + ((Date.parse(d) - t0) / span) * (W - 8);
  const y = (v: number) => (range ? H - 4 - ((v - min) / range) * (H - 8) : H / 2);
  const last = p[p.length - 1];
  const change = Number((last.value - p[p.length - 2].value).toFixed(2));
  const text = `${t.name}: ${p.map((q) => `${q.value} on ${day(q.day)}`).join(", ")}`;
  return (
    <span className="pt-trend" title={text}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={text}>
        <polyline points={p.map((q) => `${x(q.day).toFixed(1)},${y(q.value).toFixed(1)}`).join(" ")} />
        <circle cx={x(last.day)} cy={y(last.value)} r="3" />
      </svg>
      <small>{change === 0 ? "same" : `${change > 0 ? "↑" : "↓"} ${Math.abs(change)}`}</small>
    </span>
  );
}
