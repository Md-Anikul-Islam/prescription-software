import { useEffect, type ReactNode } from "react";

/** A centred dialog over the editor. Esc and the backdrop close it. */
export function Modal({
  title,
  onClose,
  children,
  footer,
  wide = false,
  full = false,
  dismissable = true,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  /** Almost the whole screen: for the builder, which holds a section editor. */
  full?: boolean;
  /** False: Esc and the backdrop do not close it (work in progress); only × and the buttons do. */
  dismissable?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && dismissable) {
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose, dismissable]);

  return (
    <div className="rxe-modal-root">
      <div className="rxe-backdrop" onClick={dismissable ? onClose : undefined} />
      <div className={`rxe-modal${wide ? " is-wide" : ""}${full ? " is-full" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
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
