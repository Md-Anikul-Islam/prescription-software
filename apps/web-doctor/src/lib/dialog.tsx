import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

type ConfirmOpts = {
  title?: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  /** Put the keyboard on Cancel, so a second Enter does not confirm. */
  focusCancel?: boolean;
};

type PromptOpts = {
  title?: string;
  defaultValue?: string;
  confirmText?: string;
  cancelText?: string;
  placeholder?: string;
};

type AlertOpts = {
  title?: string;
  confirmText?: string;
};

type DialogRequest =
  | {
      kind: "confirm";
      message: string;
      opts: ConfirmOpts;
      resolve: (ok: boolean) => void;
    }
  | {
      kind: "prompt";
      message: string;
      opts: PromptOpts;
      resolve: (value: string | null) => void;
    }
  | {
      kind: "alert";
      message: string;
      opts: AlertOpts;
      resolve: () => void;
    };

export type DialogApi = {
  confirm: (message: string, opts?: ConfirmOpts) => Promise<boolean>;
  prompt: (message: string, opts?: PromptOpts | string) => Promise<string | null>;
  alert: (message: string, opts?: AlertOpts) => Promise<void>;
};

const DialogContext = createContext<DialogApi | null>(null);

/** Imperative bridge for non-React call sites (MobX actions, etc.). */
let bridge: DialogApi | null = null;

export function getDialog(): DialogApi {
  if (bridge) return bridge;
  // Fallback before provider mounts (should be rare).
  return {
    confirm: async (message) => window.confirm(message),
    prompt: async (message, opts) => {
      const def = typeof opts === "string" ? opts : opts?.defaultValue || "";
      return window.prompt(message, def);
    },
    alert: async (message) => {
      window.alert(message);
    },
  };
}

export function DialogProvider({ children }: { children: ReactNode }) {
  const [active, setActive] = useState<DialogRequest | null>(null);
  const [promptValue, setPromptValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const queueRef = useRef<DialogRequest[]>([]);

  const showNext = useCallback(() => {
    setActive((cur) => {
      if (cur) return cur;
      const next = queueRef.current.shift() || null;
      if (next?.kind === "prompt") {
        setPromptValue(next.opts.defaultValue || "");
      }
      return next;
    });
  }, []);

  const enqueue = useCallback(
    (req: DialogRequest) => {
      queueRef.current.push(req);
      showNext();
    },
    [showNext]
  );

  const closeCurrent = useCallback(() => {
    setActive(null);
    window.setTimeout(() => showNext(), 0);
  }, [showNext]);

  const api = useMemo<DialogApi>(
    () => ({
      confirm: (message, opts = {}) =>
        new Promise<boolean>((resolve) => {
          enqueue({ kind: "confirm", message, opts, resolve });
        }),
      prompt: (message, opts = {}) =>
        new Promise<string | null>((resolve) => {
          const normalized: PromptOpts =
            typeof opts === "string" ? { defaultValue: opts } : opts || {};
          enqueue({ kind: "prompt", message, opts: normalized, resolve });
        }),
      alert: (message, opts = {}) =>
        new Promise<void>((resolve) => {
          enqueue({ kind: "alert", message, opts, resolve });
        }),
    }),
    [enqueue]
  );

  useEffect(() => {
    bridge = api;
    return () => {
      if (bridge === api) bridge = null;
    };
  }, [api]);

  useEffect(() => {
    if (active?.kind === "prompt") {
      window.setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [active]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        // This dialog only: the panel behind it stays open.
        e.stopImmediatePropagation();
        if (active.kind === "confirm") active.resolve(false);
        else if (active.kind === "prompt") active.resolve(null);
        else active.resolve();
        closeCurrent();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active, closeCurrent]);

  const title =
    active?.opts.title ||
    (active?.kind === "confirm" ? "Please confirm" : active?.kind === "prompt" ? "Input needed" : "Notice");

  const onConfirm = () => {
    if (!active) return;
    if (active.kind === "confirm") active.resolve(true);
    else if (active.kind === "prompt") active.resolve(promptValue);
    else active.resolve();
    closeCurrent();
  };

  const onCancel = () => {
    if (!active) return;
    if (active.kind === "confirm") active.resolve(false);
    else if (active.kind === "prompt") active.resolve(null);
    else active.resolve();
    closeCurrent();
  };

  const onPromptSubmit = (e: FormEvent) => {
    e.preventDefault();
    onConfirm();
  };

  return (
    <DialogContext.Provider value={api}>
      {children}
      {active ? (
        <div className="cos-dialog-root" role="presentation">
          <div className="cos-dialog-backdrop" onClick={onCancel} />
          <div
            className="cos-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cos-dialog-title"
          >
            <h2 id="cos-dialog-title">{title}</h2>
            <p className="cos-dialog-message">{active.message}</p>
            {active.kind === "prompt" ? (
              <form onSubmit={onPromptSubmit}>
                <input
                  ref={inputRef}
                  className="cos-dialog-input"
                  value={promptValue}
                  placeholder={active.opts.placeholder || ""}
                  onChange={(e) => setPromptValue(e.target.value)}
                />
              </form>
            ) : null}
            <div className="cos-dialog-actions">
              {active.kind !== "alert" ? (
                <button type="button" className="btn btn-secondary" autoFocus={active.kind === "confirm" && active.opts.focusCancel} onClick={onCancel}>
                  {active.opts.cancelText || "Cancel"}
                </button>
              ) : null}
              <button
                type="button"
                className={`btn ${active.kind === "confirm" && active.opts.danger ? "btn-danger" : "btn-primary"}`}
                onClick={onConfirm}
              >
                {active.opts.confirmText || (active.kind === "alert" ? "OK" : "Confirm")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </DialogContext.Provider>
  );
}

export function useDialog() {
  const ctx = useContext(DialogContext);
  if (!ctx) throw new Error("useDialog requires DialogProvider");
  return ctx;
}
