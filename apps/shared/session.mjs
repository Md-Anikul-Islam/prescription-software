/**
 * Staying signed in, for the doctor, assistant and admin apps.
 *
 * The access token lasts 15 minutes and is in localStorage, so a reload works
 * offline and all tabs share it. The refresh token, which gets new ones, is in
 * a cookie that scripts cannot read, or in the desktop app's encrypted store.
 */
const ASK_MS = 10_000;
/** After a failed try, requests go straight out for this long instead of waiting for another. */
const REST_MS = 5_000;

export function createSession({ app, tokenKey, apiBase, onSignedOut }) {
  const untilKey = `${tokenKey}.until`;
  const endedKey = `${tokenKey}.ended`;
  const store = globalThis.localStorage;
  const desktop = () => (globalThis.window?.clinicalOSDesktop?.sessionTokenGet ? globalThis.window.clinicalOSDesktop : null);
  let asking = null;
  let failedAt = 0;

  const token = () => store.getItem(tokenKey) || "";

  function clear() {
    store.removeItem(tokenKey);
    store.removeItem(untilKey);
    void desktop()?.sessionTokenSet(app, null).catch(() => undefined);
  }

  /** Keeps what login or refresh answered. The refresh token first: without it the rest is useless. */
  async function save({ accessToken, expiresInSec, refreshToken }) {
    if (refreshToken) await desktop()?.sessionTokenSet(app, refreshToken);
    // This device's own clock, not the token's date: clinic PCs often have the wrong time.
    const early = Math.min(60, (expiresInSec || 0) / 4);
    if (expiresInSec) store.setItem(untilKey, String(Date.now() + (expiresInSec - early) * 1000));
    else store.removeItem(untilKey);
    store.setItem(tokenKey, accessToken);
  }

  /** To add to the login request, which also needs `credentials: "include"`. */
  function loginFields() {
    if (desktop()) return { app, keep: "token" };
    // A desktop app from before this cannot keep a refresh token: it gets the longer login.
    return globalThis.window?.clinicalOSDesktop ? {} : { app };
  }

  async function ask(used) {
    const now = token();
    if (!now) return "rejected";
    if (now !== used) return "ok"; // another tab was first
    const post = (body, credentials) =>
      fetch(`${apiBase()}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        credentials,
        cache: "no-store",
        signal: AbortSignal.timeout(ASK_MS),
      });
    try {
      let res = null;
      if (desktop()) {
        const refreshToken = await desktop().sessionTokenGet(app);
        if (refreshToken) res = await post({ app, refreshToken }, "omit");
      } else res = await post({ app }, "include");
      // 404: the server was put back to a version without sessions.
      if (!res || res.status === 401 || res.status === 404) {
        if (token() !== now) return token() ? "ok" : "rejected";
        clear();
        onSignedOut?.();
        return "rejected";
      }
      if (!res.ok) throw new Error(String(res.status));
      const next = await res.json();
      if (token() !== now) return token() ? "ok" : "rejected"; // signed out, or in again, meanwhile
      await save(next);
      failedAt = 0;
      return "ok";
    } catch {
      failedAt = Date.now();
      return "unavailable";
    }
  }

  /** One at a time, over all tabs: "ok", "rejected" (signed out) or "unavailable" (no answer: still signed in). */
  function renew(used) {
    const locks = globalThis.navigator?.locks;
    asking ??= (locks ? locks.request(`cos.refresh.${app}`, () => ask(used)) : ask(used)).finally(() => {
      asking = null;
    });
    return asking;
  }

  /** The access token, renewed first when it is about to run out. */
  async function fresh() {
    const t = token();
    const until = Number(store.getItem(untilKey));
    if (t && until && Date.now() >= until && Date.now() - failedAt > REST_MS) await renew(t);
    return token();
  }

  /** fetch, signed in. A 401 answer means really signed out; no connection throws, as fetch does. */
  async function signedFetch(url, init = {}) {
    const send = (t) => fetch(url, { ...init, headers: { ...init.headers, ...(t ? { Authorization: `Bearer ${t}` } : {}) } });
    const t = await fresh();
    const res = await send(t);
    if (res.status !== 401 || !t) return res;
    const outcome = await renew(t);
    if (outcome === "unavailable") throw new TypeError("Failed to fetch");
    return outcome === "ok" ? send(token()) : res;
  }

  /** Ends the session on the server. Kept for later when there is no connection. */
  async function tellEnded() {
    const ended = store.getItem(endedKey);
    if (!ended) return;
    try {
      const res = await fetch(`${apiBase()}/auth/logout`, { method: "POST", headers: { Authorization: `Bearer ${ended}` }, keepalive: true });
      if (res.ok && store.getItem(endedKey) === ended) store.removeItem(endedKey);
    } catch {
      /* next start, or when the connection is back */
    }
  }

  function logout() {
    const t = token();
    if (t) store.setItem(endedKey, t);
    clear();
    void tellEnded();
  }

  globalThis.window?.addEventListener?.("online", () => void tellEnded());
  // Later: the desktop app sets the API address after the page has loaded.
  if (store.getItem(endedKey)) setTimeout(() => void tellEnded(), 3000);

  return { token, save, clear, loginFields, fetch: signedFetch, logout };
}
