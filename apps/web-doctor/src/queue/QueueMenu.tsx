import { Link } from "react-router-dom";
import { Caret, HeaderMenu } from "../components/HeaderMenus";
import { currentRow, useQueue, waitingRows } from "./store";
import { useQueueActions } from "./useQueueActions";
import "./queue.css";

/** The queue in the header: who is in the room, and the call buttons, on every page. */
export function QueueMenu() {
  const { board, chamberId } = useQueue();
  const act = useQueueActions();
  if (!chamberId) return null;
  const now = currentRow(board);
  const waiting = waitingRows(board);
  const next = waiting[0];
  const paused = !!board?.pause && (board.pause.until === null || Date.parse(board.pause.until) > Date.now());

  return (
    <HeaderMenu
      label={now ? `Queue: serial ${now.serial} in the room, ${waiting.length} waiting` : `Queue: ${waiting.length} waiting`}
      className="hdr-queue"
      button={
        <>
          <svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M7.5 5h9M7.5 10h9M7.5 15h9M3.5 5h.01M3.5 10h.01M3.5 15h.01" />
          </svg>
          <span className="hdr-count">{now ? now.serial : "–"}</span>
          <Caret />
        </>
      }
    >
      {(close) => (
        <div className="qm">
          <div className="qm-line">
            <small>Now seeing</small>
            <strong>{now ? `${now.serial} · ${now.patient?.name ?? ""}` : "Nobody"}</strong>
          </div>
          <div className="qm-line">
            <small>Next</small>
            <span>{next ? `${next.serial} · ${next.patient?.name ?? ""}` : "Nobody waiting"}</span>
          </div>
          {paused ? (
            <div className="qm-paused">
              <span>Visits paused for an announcement</span>
              <button type="button" className="btn btn-secondary btn-sm" disabled={act.busy} onClick={() => void act.resume()}>
                Resume
              </button>
            </div>
          ) : (
            <button type="button" className="btn hdr-wide" disabled={act.busy || !next} onClick={() => void act.callNext()}>
              Call next
            </button>
          )}
          {now && (
            <div className="qm-pair">
              <button type="button" className="btn btn-secondary" disabled={act.busy || paused} onClick={() => void act.callRow(now)}>
                Call again
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  act.openRx(now);
                  close();
                }}
              >
                Write Rx
              </button>
            </div>
          )}
          <div className="hdr-pop-foot">
            <Link to="/queue" className="hdr-item" onClick={close}>
              Open queue · {waiting.length} waiting
            </Link>
          </div>
        </div>
      )}
    </HeaderMenu>
  );
}
