import { apiBase, authFetch, getToken } from "../api/client";
import { grouped, retryDelay, sseReader } from "./sse";

/**
 * Live updates. The server says what kind of thing changed, never what it is;
 * the screens then reload it through the normal API. Polling stays on as the
 * backup: slow while connected, as before when not.
 */

export type Signal = "queue" | "appointments" | "patients" | "org" | "catalog" | "layout";
const ALL: Signal[] = ["queue", "appointments", "patients", "org", "catalog", "layout"];

/** Backup for missed live signals, and for changes made by seeds or scripts. */
if (typeof window !== "undefined") {
  window.addEventListener("cos:content-changed", (event) => {
    const changed = (event as CustomEvent<{ changed?: string[] }>).detail?.changed ?? [];
    const signals = new Set<Signal>();
    for (const domain of changed) {
      if (domain === "api") {
        signals.add("org");
        signals.add("catalog");
        signals.add("layout");
      } else if (domain === "org") signals.add("org");
      else if (domain === "billing") {
        signals.add("org");
        signals.add("catalog");
      } else if (domain === "layouts") signals.add("layout");
      else if (["settings", "medicines", "presets"].includes(domain)) signals.add("catalog");
    }
    if (signals.size) reload([...signals]);
  });
}
/** The server pings every 25 seconds. Silence for this long means the connection is dead. */
const SILENT_MS = 60_000;

const screens = new Set<{ types: Signal[]; run: () => void }>();
const liveListeners = new Set<() => void>();
let live = false;

function setLive(next: boolean) {
  if (live === next) return;
  live = next;
  liveListeners.forEach((l) => l());
}

const reload = grouped((names) => {
  for (const s of [...screens]) if (s.types.some((t) => names.has(t))) s.run();
});

/** Runs when something of these types changed, and after a reconnect: signals may have been missed. */
export function onSignal(types: Signal[], run: () => void): () => void {
  const screen = { types, run };
  screens.add(screen);
  return () => void screens.delete(screen);
}

/** Reloads on a schedule: every `live` ms while connected, every `offline` ms when not. */
export function poll(run: () => unknown, every: { live: number; offline: number }): () => void {
  let on = true;
  let timer = 0;
  const plan = () => {
    window.clearTimeout(timer);
    if (on) timer = window.setTimeout(tick, live ? every.live : every.offline);
  };
  const tick = async () => {
    try {
      await run();
    } finally {
      plan();
    }
  };
  liveListeners.add(plan);
  plan();
  return () => {
    on = false;
    window.clearTimeout(timer);
    liveListeners.delete(plan);
  };
}

/** One stream for this tab, until the returned function is called. Stays open in hidden tabs: calls are read aloud from there. */
export function connectRealtime(chamberId: string | null): () => void {
  let on = true;
  let failures = 0;
  let timer = 0;
  let stream: AbortController | null = null;

  const open = async () => {
    const mine = new AbortController();
    stream = mine;
    let silence = 0;
    const alive = () => {
      window.clearTimeout(silence);
      silence = window.setTimeout(() => mine.abort(), SILENT_MS);
    };
    try {
      alive();
      // fetch, not EventSource, which cannot send the Authorization header.
      const res = await authFetch(`${apiBase()}/events${chamberId ? `?chamberId=${chamberId}` : ""}`, {
        cache: "no-store",
        signal: mine.signal,
      });
      if (!res.ok || !res.body) throw new Error(`Live updates: ${res.status}`);
      const read = sseReader((name) => {
        if (!on || stream !== mine) return;
        if (name === "ready") {
          failures = 0;
          setLive(true);
          reload(ALL);
        } else if (name !== "ping") reload([name]);
      });
      const text = new TextDecoder();
      const body = res.body.getReader();
      for (;;) {
        const { done, value } = await body.read();
        if (done) break;
        alive();
        read(text.decode(value, { stream: true }));
      }
    } catch {
      /* offline, or live updates are off: polling goes on */
    } finally {
      window.clearTimeout(silence);
      if (on && stream === mine) {
        setLive(false);
        if (getToken()) timer = window.setTimeout(open, retryDelay(failures++));
      }
    }
  };
  const now = () => {
    if (live) return;
    window.clearTimeout(timer);
    const previous = stream;
    stream = null;
    previous?.abort();
    failures = 0;
    timer = window.setTimeout(open, 0);
  };

  void open();
  window.addEventListener("online", now);
  const resumed = () => {
    if (document.visibilityState !== "visible") return;
    if (live) reload(["org", "catalog", "layout"]);
    else now();
  };
  document.addEventListener("visibilitychange", resumed);
  return () => {
    on = false;
    document.removeEventListener("visibilitychange", resumed);
    window.removeEventListener("online", now);
    window.clearTimeout(timer);
    stream?.abort();
    setLive(false);
  };
}
