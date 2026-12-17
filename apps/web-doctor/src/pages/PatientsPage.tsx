import { useEffect, useState } from "react";
import * as api from "../api/client";
import type { Patient } from "../api/types";
import { useT } from "../lib/i18n";
import { useToast } from "../lib/toast";

export function PatientsPage() {
  const { toast } = useToast();
  const tr = useT();
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Patient[]>([]);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [total, setTotal] = useState(0);
  const [take] = useState(25);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setPage(1);
  }, [q]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setLoading(true);
      api
        .searchPatients(q.trim(), { page, take })
        .then((res) => {
          setRows(res.items);
          setTotal(res.total);
          setPageCount(res.pageCount);
        })
        .catch((ex) => toast(ex instanceof Error ? ex.message : "Search failed", "err"))
        .finally(() => setLoading(false));
    }, 200);
    return () => window.clearTimeout(t);
  }, [q, page, take, toast]);

  const from = total === 0 ? 0 : (page - 1) * take + 1;
  const to = Math.min(total, page * take);

  return (
    <div className="panel">
      <h2>{tr("patients")}</h2>
      <label className="field" style={{ maxWidth: 420, marginBottom: 12 }}>
        <span>{tr("searchNamePhone")}</span>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("startTyping")} />
      </label>
      <div className="pager-bar">
        <span className="muted small">
          {loading ? tr("searching") : `${from}–${to} of ${total}`}
        </span>
        <div className="pager-btns">
          <button
            type="button"
            className="secondary"
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            {tr("previous")}
          </button>
          <span className="small">
            {tr("pageOf")} {page} / {pageCount}
          </span>
          <button
            type="button"
            className="secondary"
            disabled={page >= pageCount || loading}
            onClick={() => setPage((p) => p + 1)}
          >
            {tr("next")}
          </button>
        </div>
      </div>
      <table className="table dense">
        <thead>
          <tr>
            <th>{tr("name")}</th>
            <th>{tr("ageSex")}</th>
            <th>{tr("phone")}</th>
            <th>{tr("allergies")}</th>
            <th>{tr("lastVisit")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id}>
              <td>{p.name}</td>
              <td>
                {p.ageYears ?? "—"} / {p.sex || "—"}
              </td>
              <td>{p.phone || "—"}</td>
              <td>{p.allergies?.join(", ") || "—"}</td>
              <td>{p.lastVisit || "—"}</td>
            </tr>
          ))}
          {!loading && rows.length === 0 ? (
            <tr>
              <td colSpan={5} className="muted">
                —
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}
