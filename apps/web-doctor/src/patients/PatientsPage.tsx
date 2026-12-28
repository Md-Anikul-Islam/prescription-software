import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { getPatientByCode, listMyPatients, type MyPatient } from "../api/client";
import { patientFacts, shortDate } from "../editor/visit/pastVisit";
import { useT } from "../lib/i18n";
import { ScanButton } from "../scan/ScanButton";
import { isPatientBarcode, patientCode } from "./patientCode";
import { onSignal } from "../lib/realtime";
import "./patients.css";

const TAKE = 25;

/** The doctor's own patients, last seen first. The search is kept in the address, so Back returns to it. */
export function PatientsPage() {
  const tr = useT();
  const navigate = useNavigate();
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

  const open = (id: string) => navigate(`/patients/${id}`, { state: { fromList: true } });

  // A USB scanner types the code and presses Enter.
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!isPatientBarcode(query)) return;
    getPatientByCode(query)
      .then((p) => open(p.id))
      .catch((ex) => setError(ex instanceof Error ? ex.message : "Could not find this patient"));
  };

  return (
    <div className="pt pt-list-page">
      <header className="pt-head">
        <h1>
          {tr("navPatients")} {total > 0 && <span className="pt-muted">{total}</span>}
        </h1>
        <form className="pt-find" role="search" onSubmit={submit}>
          <input
            className="pt-search"
            type="search"
            autoFocus
            value={q}
            placeholder="Name, mobile or patient ID"
            aria-label="Search patients by name, mobile or patient ID"
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
          <ScanButton onPatient={(p) => open(p.id)} />
        </form>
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
        <div className="pt-card">
          <table className="pt-table">
            <thead>
              <tr>
                <th>Patient</th>
                <th>ID</th>
                <th>Mobile</th>
                <th>Last visit</th>
                <th>Follow-up</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const dx = p.lastDiagnosis.split("\n")[0];
                return (
                  <tr key={p.id}>
                    <td className="pt-who">
                      <Link to={`/patients/${p.id}`} state={{ fromList: true }} className="pt-name">
                        {p.name}
                      </Link>
                      <small>{patientFacts(p)}</small>
                    </td>
                    <td className="pt-id">{patientCode(p.patientNo) || "—"}</td>
                    <td className="pt-phone">{p.phone || <span className="pt-muted">No mobile</span>}</td>
                    <td className="pt-last">
                      {p.lastSeenAt ? shortDate(p.lastSeenAt) : <span className="pt-muted">Not seen yet</span>}
                      {dx && <small title={dx}>{dx}</small>}
                    </td>
                    <td className={`pt-next${p.nextFollowUp ? "" : " is-none"}`}>{p.nextFollowUp ? shortDate(`${p.nextFollowUp}T00:00:00`) : "—"}</td>
                  </tr>
                );
              })}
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
