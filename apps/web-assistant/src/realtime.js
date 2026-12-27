/**
 * Live updates for the assistant desk: the server says that something changed,
 * and the desk reloads it. Same rules as web-doctor/src/lib/realtime.ts.
 */
const SILENT_MS = 60_000;

let live = false;
export const isLive = () => live;

/** `onChange(names)` runs once for signals that come together; "ready" means reload everything. */
export function connectRealtime({ url, token, onChange, onLive }) {
  let on = true;
  let failures = 0;
  let timer = 0;
  let group = 0;
  let names = new Set();
  let stream = null;

  const setLive = (next) => {
    if (live === next) return;
    live = next;
    onLive?.(live);
  };
  const tell = (name) => {
    names.add(name);
    if (group) return;
    group = setTimeout(() => {
      const now = names;
      names = new Set();
      group = 0;
      if (on) onChange(now);
    }, 150);
  };

  const open = async () => {
    const mine = new AbortController();
    stream = mine;
    let silence = 0;
    const alive = () => {
      clearTimeout(silence);
      silence = setTimeout(() => mine.abort(), SILENT_MS);
    };
    try {
      alive();
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: mine.signal });
      if (!res.ok || !res.body) throw new Error(String(res.status));
      const text = new TextDecoder();
      const body = res.body.getReader();
      let rest = "";
      for (;;) {
        const { done, value } = await body.read();
        if (done) break;
        alive();
        const parts = (rest + text.decode(value, { stream: true })).split("\n\n");
        rest = parts.pop() ?? "";
        for (const part of parts) {
          const name = part.match(/^event: ?(.*)$/m)?.[1];
          if (name === "ready") {
            failures = 0;
            setLive(true);
          }
          if (name && name !== "ping") tell(name);
        }
      }
    } catch {
      /* offline: the desk polls, and a real sign-out is noticed there */
    } finally {
      clearTimeout(silence);
      if (on) {
        setLive(false);
        const full = Math.min(30_000, 1000 * 2 ** Math.min(failures++, 5));
        timer = setTimeout(open, full * (0.5 + Math.random() / 2));
      }
    }
  };

  void open();
  return () => {
    on = false;
    clearTimeout(timer);
    clearTimeout(group);
    stream?.abort();
    setLive(false);
  };
}
