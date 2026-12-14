import { useEffect, useRef, useState } from "react";
import * as api from "../api/client";
import type { MedicineHit, RxLineDraft } from "../api/types";
import { FREQ_OPTIONS, normalizeFrequency } from "../lib/frequency";

const INSTR_CHIPS = ["After food", "Before food", "With food", "At bedtime"] as const;

function newLine(hit: MedicineHit): RxLineDraft {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    medicineId: hit.medicineId,
    brand: hit.brand || "",
    generic: hit.generic || "",
    strength: hit.strength || "",
    dose: "1",
    frequency: "Once daily",
    durationDays: 5,
    instruction: "After food",
  };
}

/**
 * 14 Dec client slice (~20% of 20 Dec allowed doctor package).
 * Clear step up from bare yesterday draft — still no login/queue/print/sign/Helper/sync.
 */
export function StarterPage() {
  const [patientName, setPatientName] = useState("Karim Hossain");
  const [ageYears, setAgeYears] = useState("42");
  const [sex, setSex] = useState("male");
  const [advice, setAdvice] = useState("");
  const [drugQ, setDrugQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [hits, setHits] = useState<MedicineHit[]>([]);
  const [lines, setLines] = useState<RxLineDraft[]>([]);
  const [error, setError] = useState("");
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (timer.current) window.clearTimeout(timer.current);
    const q = drugQ.trim();
    if (q.length < 2) {
      setHits([]);
      setBusy(false);
      setError("");
      return;
    }
    setBusy(true);
    timer.current = window.setTimeout(() => {
      void api
        .searchMedicines(q, 16)
        .then((rows) => {
          setHits(rows);
          setError("");
        })
        .catch((err) => {
          setHits([]);
          setError(err instanceof Error ? err.message : "Search failed");
        })
        .finally(() => setBusy(false));
    }, 220);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [drugQ]);

  function addHit(hit: MedicineHit) {
    setLines((prev) => [...prev, newLine(hit)]);
    setDrugQ("");
    setHits([]);
  }

  function updateLine(key: string, patch: Partial<RxLineDraft>) {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  function removeLine(key: string) {
    setLines((prev) => prev.filter((l) => l.key !== key));
  }

  return (
    <div className="starter">
      <header className="starter-top">
        <div>
          <p className="starter-eyebrow">Clinical OS · Doctor · 14 Dec</p>
          <h1>Prescribe draft</h1>
          <p className="starter-lede">
            Today’s client slice (~20% toward 20 Dec): patient strip, DGDA medicine search, editable
            Rx lines + advice. Queue, print, and chamber come next days — not this screen.
          </p>
        </div>
        <span className="starter-badge">14 Dec · ~20%</span>
      </header>

      <ol className="starter-roadmap" aria-label="Doctor demo roadmap">
        <li className="is-now">14 · Draft Rx</li>
        <li>15 · Queue</li>
        <li>16 · Full compose</li>
        <li>17 · Print</li>
        <li>18 · Pharma bind</li>
        <li>20 · Guidelines + anatomy</li>
      </ol>

      <div className="starter-grid">
        <div className="starter-main">
          <section className="starter-card" aria-label="Patient">
            <h2>Patient (draft)</h2>
            <div className="starter-patient-row">
              <label className="starter-field">
                <span>Name</span>
                <input
                  id="starter-patient"
                  type="text"
                  placeholder="e.g. Karim Hossain"
                  value={patientName}
                  onChange={(e) => setPatientName(e.target.value)}
                  autoComplete="off"
                />
              </label>
              <label className="starter-field starter-field-sm">
                <span>Age</span>
                <input
                  type="number"
                  min={0}
                  max={120}
                  value={ageYears}
                  onChange={(e) => setAgeYears(e.target.value)}
                />
              </label>
              <label className="starter-field starter-field-sm">
                <span>Sex</span>
                <select value={sex} onChange={(e) => setSex(e.target.value)}>
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                  <option value="others">Others</option>
                </select>
              </label>
            </div>
          </section>

          <section className="starter-card" aria-label="Medicine search">
            <h2>Add medicine</h2>
            <label className="starter-field">
              <span>Search DGDA catalog</span>
              <input
                id="starter-drug-q"
                type="search"
                autoFocus
                placeholder="Brand or generic (e.g. para, amox, seclo)"
                value={drugQ}
                onChange={(e) => setDrugQ(e.target.value)}
                autoComplete="off"
              />
            </label>
            {busy ? <p className="starter-hint">Searching…</p> : null}
            {error ? <p className="starter-error">{error}</p> : null}
            {!busy && drugQ.trim().length >= 2 && !error && hits.length === 0 ? (
              <p className="starter-hint">No matches.</p>
            ) : null}
            {hits.length > 0 ? (
              <ul className="starter-hits">
                {hits.map((hit) => (
                  <li key={hit.medicineId || hit.id}>
                    <button type="button" onClick={() => addHit(hit)}>
                      <strong>{hit.brand}</strong>
                      <span>
                        {hit.generic}
                        {hit.strength ? ` · ${hit.strength}` : ""}
                        {hit.form ? ` · ${hit.form}` : ""}
                      </span>
                      {hit.company ? <em>{hit.company}</em> : null}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>

          <section className="starter-card starter-rx" aria-label="Prescription draft">
            <div className="starter-rx-head">
              <h2>Rx lines</h2>
              <span className="starter-hint">
                {lines.length === 0 ? "Add from search" : `${lines.length} line(s)`}
              </span>
            </div>
            {lines.length === 0 ? (
              <p className="starter-empty">No medicines yet — search above and click a brand.</p>
            ) : (
              <div className="starter-table-wrap">
                <table className="starter-table">
                  <thead>
                    <tr>
                      <th>Medicine</th>
                      <th>Dose</th>
                      <th>How often</th>
                      <th>Days</th>
                      <th>Instruction</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((line) => (
                      <tr key={line.key}>
                        <td>
                          <strong>{line.brand}</strong>
                          <div className="starter-sub">
                            {line.generic}
                            {line.strength ? ` · ${line.strength}` : ""}
                          </div>
                        </td>
                        <td>
                          <input
                            value={line.dose}
                            onChange={(e) => updateLine(line.key, { dose: e.target.value })}
                            aria-label="Dose"
                          />
                        </td>
                        <td>
                          <select
                            value={normalizeFrequency(line.frequency)}
                            onChange={(e) =>
                              updateLine(line.key, {
                                frequency: normalizeFrequency(e.target.value),
                              })
                            }
                            aria-label="How often"
                          >
                            {FREQ_OPTIONS.map((f) => (
                              <option key={f.value} value={f.value}>
                                {f.labelEn}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input
                            type="number"
                            min={1}
                            value={line.durationDays}
                            onChange={(e) =>
                              updateLine(line.key, {
                                durationDays: Math.max(1, Number(e.target.value) || 1),
                              })
                            }
                            aria-label="Days"
                          />
                        </td>
                        <td>
                          <input
                            value={line.instruction || ""}
                            onChange={(e) =>
                              updateLine(line.key, { instruction: e.target.value })
                            }
                            aria-label="Instruction"
                            list={`instr-${line.key}`}
                          />
                          <datalist id={`instr-${line.key}`}>
                            {INSTR_CHIPS.map((c) => (
                              <option key={c} value={c} />
                            ))}
                          </datalist>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="starter-remove"
                            onClick={() => removeLine(line.key)}
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {lines.length > 0 ? (
              <div className="starter-instr-chips" aria-label="Quick instructions">
                {INSTR_CHIPS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className="starter-chip"
                    onClick={() => {
                      const last = lines[lines.length - 1];
                      if (last) updateLine(last.key, { instruction: c });
                    }}
                  >
                    {c}
                  </button>
                ))}
              </div>
            ) : null}
          </section>

          <section className="starter-card" aria-label="Advice">
            <h2>Advice (draft)</h2>
            <textarea
              rows={3}
              placeholder="e.g. Rest, drink fluids, follow up in 5 days…"
              value={advice}
              onChange={(e) => setAdvice(e.target.value)}
            />
            <p className="starter-hint">Saved with the visit later — draft only today.</p>
          </section>
        </div>

        <aside className="starter-aside">
          <section className="starter-card starter-teaser">
            <h2>Library · guidelines</h2>
            <p>
              Clinical guidelines shelf lands by <strong>20 Dec</strong>. Case studies and journals
              stay off the client demo this month.
            </p>
            <p className="starter-hint">Anatomy studio also on 20 Dec.</p>
          </section>
          <section className="starter-card starter-teaser starter-muted">
            <h2>Not on this build</h2>
            <ul>
              <li>Queue / login workbench</li>
              <li>Print pad (17 Dec)</li>
              <li>Sign, sync, Helper</li>
              <li>Auto chamber / language</li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
