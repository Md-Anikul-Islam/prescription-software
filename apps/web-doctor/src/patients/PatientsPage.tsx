import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { listMyPatients, type MyPatient } from "../api/client";
import { patientFacts, shortDate } from "../editor/visit/pastVisit";
import { useAuth } from "../lib/auth";
import { useT } from "../lib/i18n";
import { onSignal } from "../lib/realtime";
import "./patients.css";

const TAKE = 25;

/** The doctor's own patients, last seen first. The search is kept in the address, so Back returns to it. */
export function PatientsPage() {
  const tr = useT();
  const { session } = useAuth();
  const chamberName = (id: string) => session?.chambers.find((c) => c.id === id)?.name ?? "Another chamber";
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [rows, setRows] = useState<MyPatient[]>([]);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const query = q.trim();
  const [changed, setChanged] = useState(false);

  // Page 1 reloads quietly. Further down, a reload would lose the doctor's place, so it is offered.
  useEffect(() => onSignal(["patients"], () => (page === 1 ? setAttempt((n) => n + 1) : setChanged(true))), [page]);

  // Page 1 starts the list again; later pages are added to it.
  useEffect(() => {
    let live = true;
    setLoading(true);
    if (page === 1) setChanged(false);
    const t = window.setTimeout(() => {
      if (page === 1) setParams(query ? { q: query } : {}, { replace: true });
      listMyPatients(query, { page, take: TAKE })
        .then((res) => {
          if (!live) return;
          setRows((old) => (page === 1 ? res.items : [...old, ...res.items.filter((p) => !old.some((o) => o.id === p.id))]));
          setTotal(res.total);
          setMore(res.page < res.pageCount);
          setError("");
        })
        .catch((e) => {
          if (!live) return;
          if (page === 1) setRows([]);
          setError(e instanceof Error ? e.message : "Could not load patients");
        })
        .finally(() => live && setLoading(false));
    }, query && page === 1 ? 200 : 0);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [query, page, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="pt">
      <header className="pt-head">
        <h1>
          {tr("navPatients")} {total > 0 && <span className="pt-muted">{total}</span>}
        </h1>
        <input
          className="pt-search"
          type="search"
          autoFocus
          value={q}
          placeholder="Search by name or mobile number"
          aria-label="Search patients"
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
        />
      </header>

      {error && (
        <p className="pt-error" role="alert">
          {error}{" "}
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </p>
      )}

      {changed && (
        <p className="pt-muted" role="status">
          The list has changed.{" "}
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPage(1)}>
            Refresh
          </button>
        </p>
      )}

      {rows.length > 0 && (
        <div className="pt-card pt-table-wrap">
          <table className="pt-table">
            <thead>
              <tr>
                <th>Patient</th>
                <th>Mobile</th>
                <th>Last seen</th>
                <th>Last diagnosis</th>
                <th className="is-num">Prescriptions</th>
                <th>Follow-up</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td>
                    <Link to={`/patients/${p.id}`} state={{ fromList: true }} className="pt-name">
                      {p.name}
                    </Link>
                    <small>
                      {patientFacts(p)} {p.chamberId && <span className="chamber-tag">{chamberName(p.chamberId)}</span>}
                    </small>
                    {(p.referredBy?.length ?? 0) > 0 && <small>Referred by {p.referredBy!.join(", ")}</small>}
                    {p.allergies.length > 0 && <span className="pt-allergy">Allergic to {p.allergies.join(", ")}</span>}
                  </td>
                  <td>{p.phone || "—"}</td>
                  <td>{p.lastSeenAt ? shortDate(p.lastSeenAt) : <span className="pt-muted">Not yet</span>}</td>
                  <td className="pt-dx">{p.lastDiagnosis.split("\n")[0] || "—"}</td>
                  <td className="is-num">{p.prescriptionCount}</td>
                  <td>{p.nextFollowUp ? shortDate(p.nextFollowUp) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!loading && !error && rows.length === 0 && (
        <p className="pt-card pt-empty">{query ? `No patient found for “${query}”.` : "No patients yet. Patients you register or prescribe for appear here."}</p>
      )}
      {loading && rows.length === 0 && <p className="pt-muted">Loading…</p>}
      {more && (
        <button type="button" className="btn btn-secondary pt-more" disabled={loading} onClick={() => setPage(page + 1)}>
          {loading ? "Loading…" : "Show more"}
        </button>
      )}
    </div>
  );
}
