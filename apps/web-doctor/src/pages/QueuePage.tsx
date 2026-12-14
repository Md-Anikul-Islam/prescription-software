import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import * as api from "../api/client";
import type { QueueRow } from "../api/types";
import { useAuth } from "../lib/auth";
import { useT } from "../lib/i18n";
import { useToast } from "../lib/toast";

export function QueuePage() {
  const { session } = useAuth();
  const { toast } = useToast();
  const tr = useT();
  const chamberId = session?.activeChamberId || "";
  const [rows, setRows] = useState<QueueRow[]>([]);

  const load = useCallback(async () => {
    if (!chamberId) {
      setRows([]);
      return;
    }
    try {
      setRows(await api.listQueue(chamberId));
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Queue failed", "err");
    }
  }, [chamberId, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="panel">
      <div className="actions-row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>{tr("chamberQueue")}</h2>
        <button className="btn btn-secondary" type="button" onClick={() => void load()}>
          {tr("refresh")}
        </button>
      </div>
      <table className="table">
        <thead>
          <tr>
            <th>{tr("serial")}</th>
            <th>{tr("patient")}</th>
            <th>{tr("status")}</th>
            <th>{tr("checkIn")}</th>
            <th>{tr("fee")}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>#{r.serial}</td>
              <td>{r.patient?.name || r.patientId}</td>
              <td>{r.status}</td>
              <td>{r.checkedInAt}</td>
              <td>{r.feeBdt != null ? `৳${r.feeBdt}` : "—"}</td>
              <td>
                <Link to="/workbench">{tr("openWorkbench")}</Link>
              </td>
            </tr>
          ))}
          {rows.length === 0 ? (
            <tr>
              <td colSpan={6} className="muted">
                {chamberId ? tr("emptyQueuePage") : tr("noChamberPick")}
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}
