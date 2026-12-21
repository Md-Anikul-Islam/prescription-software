import { useEffect, useRef, type ReactNode } from "react";
import "./queue.css";

/** A small modal. Closes on Esc, × and a press outside it. */
export function QueueDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog ref={ref} className="qd" aria-labelledby="qd-title" onClose={onClose} onPointerDown={(e) => e.target === ref.current && onClose()}>
      <div className="qd-body">
        <header className="qd-head">
          <h2 id="qd-title">{title}</h2>
          <button type="button" className="q-icon" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
