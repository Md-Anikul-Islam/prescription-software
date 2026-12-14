import { useEffect, useRef, useState } from "react";
import * as api from "../api/client";
import type { MedicineHit, RxLineDraft } from "../api/types";
import { FREQ_OPTIONS, normalizeFrequency } from "../lib/frequency";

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

/** Intentionally bare first slice for client kickoff demos — medicines + Rx draft only. */
export function StarterPage() {
  const [patientName, setPatientName] = useState("");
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
          <p className="starter-eyebrow">Clinical OS · Doctor</p>
          <h1>Prescription starter</h1>
          <p className="starter-lede">
            Early build (~20% of the 20 Dec doctor demo) — patient name + medicine search into an Rx
            draft. More each day through 20 Dec; print later. Sign / sync / support stay off this month.
          </p>
        </div>
        <span className="starter-badge">14 Dec · ~20%</span>
      </header>

      <section className="starter-search" aria-label="Patient">
        <label htmlFor="starter-patient">Patient name (draft)</label>
        <input
          id="starter-patient"
          type="text"
          placeholder="e.g. Karim Hossain"
          value={patientName}
          onChange={(e) => setPatientName(e.target.value)}
          autoComplete="off"
        />
      </section>

      <section className="starter-search" aria-label="Medicine search">
        <label htmlFor="starter-drug-q">Medicines</label>
        <input
          id="starter-drug-q"
          type="search"
          autoFocus
          placeholder="Type brand or generic (e.g. para, amox)"
          value={drugQ}
          onChange={(e) => setDrugQ(e.target.value)}
          autoComplete="off"
        />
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

      <section className="starter-rx" aria-label="Prescription draft">
        <div className="starter-rx-head">
          <h2>Rx</h2>
          <span className="starter-hint">
            {lines.length === 0 ? "Add medicines from search" : `${lines.length} line(s)`}
          </span>
        </div>
        {lines.length === 0 ? (
          <p className="starter-empty">No medicines on this prescription yet.</p>
        ) : (
          <table className="starter-table">
            <thead>
              <tr>
                <th>Medicine</th>
                <th>Dose</th>
                <th>Freq</th>
                <th>Days</th>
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
                        updateLine(line.key, { frequency: normalizeFrequency(e.target.value) })
                      }
                      aria-label="How often"
                    >
                      {FREQ_OPTIONS.map((f) => (
                        <option key={f.value} value={f.value}>
                          {f.labelEn} — {f.labelBn}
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
        )}
      </section>
    </div>
  );
}
