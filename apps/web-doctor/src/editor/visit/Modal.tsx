import { useEffect, type ReactNode } from "react";

/** A centred dialog over the editor. Esc and the backdrop close it. */
export function Modal({
  title,
  onClose,
  children,
  footer,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    <div className="rxe-modal-root">
      <div className="rxe-backdrop" onClick={onClose} />
      <div className={`rxe-modal${wide ? " is-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="rxe-modal-head">
          <h2>{title}</h2>
          <button type="button" className="rxe-icon-btn" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="rxe-modal-body">{children}</div>
        {footer && <footer className="rxe-modal-foot">{footer}</footer>}
      </div>
    </div>
  );
}
