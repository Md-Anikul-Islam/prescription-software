import { useEffect, useState } from "react";
import { apiBase, authFetch, getToken } from "../api/client";
import {
  acknowledgeConflict,
  clearConflicts,
  listConflicts,
  subscribe,
} from "../sync/engine";

type ServerCase = {
  id: string;
  createdAt: string;
  status: string;
  resolution?: string;
  entityType?: string;
  entityId?: string;
  reason?: string;
  adminNote?: string;
};

export function ConflictPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [localRows, setLocalRows] = useState(() => listConflicts());
  const [serverRows, setServerRows] = useState<ServerCase[]>([]);
  const [serverErr, setServerErr] = useState("");

  useEffect(() => {
    if (!open) return;
    setLocalRows(listConflicts());
    const unsub = subscribe(() => setLocalRows(listConflicts()));

    if (getToken()) {
      void authFetch(`${apiBase()}/sync/conflicts?status=open&take=40`)
        .then(async (res) => {
          if (!res.ok) throw new Error(await res.text());
          return res.json();
        })
        .then((body) => {
          setServerRows(body.conflicts || []);
          setServerErr("");
        })
        .catch((err) => {
          setServerErr(err instanceof Error ? err.message : String(err));
        });
    }

    return unsub;
  }, [open]);

  if (!open) return null;

  return (
    <div className="wb-overlay" role="dialog" aria-modal="true" aria-label="Sync conflicts">
      <div className="wb-overlay-card">
        <div className="actions-row" style={{ justifyContent: "space-between" }}>
          <h2 style={{ margin: 0 }}>Sync conflicts</h2>
          <button className="btn btn-ghost" type="button" onClick={onClose}>
            Close
          </button>
        </div>

        <h3 style={{ fontSize: "0.95rem" }}>Server cases (open)</h3>
        <p className="muted small">
          Tracked by API for admin ack/close. Idempotent Rx acks are omitted.
        </p>
        {serverErr ? <p className="error small">{serverErr}</p> : null}
        {serverRows.length === 0 && !serverErr ? (
          <p className="muted">No open server cases.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>When</th>
                <th>Kind</th>
                <th>Entity</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {serverRows.map((c) => (
                <tr key={c.id}>
                  <td className="small">{String(c.createdAt).slice(0, 19)}</td>
                  <td>
                    <code>{c.resolution}</code>
                  </td>
                  <td>
                    {c.entityType}{" "}
                    <code className="small">{String(c.entityId || "").slice(0, 8)}</code>
                  </td>
                  <td className="small">{c.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <h3 style={{ fontSize: "0.95rem", marginTop: 16 }}>Local notes</h3>
        <p className="muted small">
          Client-side conflict/dead-letter log. Acknowledge after reviewing. Admins resolve server
          cases in the Admin → Sync conflicts board.
        </p>
        {localRows.length === 0 ? (
          <p className="muted">No local conflict notes.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>When</th>
                <th>Entity</th>
                <th>Resolution</th>
                <th>Reason</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {localRows.map((c, i) => {
                const id = String(c.opId || c.entityId || i);
                return (
                  <tr key={`${id}-${i}`}>
                    <td className="small">{String(c.seenAt || "—").slice(0, 19)}</td>
                    <td>
                      {String(c.entityType || "—")}{" "}
                      <code className="small">{String(c.entityId || c.opId || "").slice(0, 8)}</code>
                    </td>
                    <td>
                      <strong>{String(c.resolution || "—")}</strong>
                    </td>
                    <td className="small">{String(c.reason || "")}</td>
                    <td>
                      <button
                        className="btn btn-ghost"
                        type="button"
                        onClick={() => acknowledgeConflict(id)}
                      >
                        Ack
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <div className="actions-row">
          <button
            className="btn btn-secondary"
            type="button"
            onClick={() => {
              clearConflicts();
              setLocalRows([]);
            }}
            disabled={!localRows.length}
          >
            Clear local
          </button>
        </div>
      </div>
    </div>
  );
}
