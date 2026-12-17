import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

type ToastKind = "ok" | "err" | "info";

interface ToastItem {
  id: number;
  message: string;
  kind: ToastKind;
}

interface ToastContextValue {
  toast: (message: string, kind?: ToastKind) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

let nextId = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const lastKeyRef = useRef("");
  const lastAtRef = useRef(0);

  const toast = useCallback((message: string, kind: ToastKind = "info") => {
    const key = `${kind}:${message}`;
    const now = Date.now();
    // Dedupe identical toasts. Errors get a longer window so poll loops (queue refresh)
    // cannot re-spam the same red toast every few seconds.
    const windowMs = kind === "err" ? 25_000 : 2500;
    if (key === lastKeyRef.current && now - lastAtRef.current < windowMs) return;
    lastKeyRef.current = key;
    lastAtRef.current = now;
    const id = nextId++;
    setItems((prev) => {
      const next = [...prev, { id, message, kind }];
      return next.length > 4 ? next.slice(-4) : next;
    });
    window.setTimeout(() => {
      setItems((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-host" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.kind === "info" ? "" : t.kind}`}>
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast requires ToastProvider");
  return ctx;
}
