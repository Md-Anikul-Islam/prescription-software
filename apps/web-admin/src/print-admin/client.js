/**
 * Stands in for the doctor app's API client. Requests go through the admin
 * page around this frame, which holds the sign-in and scopes every call to
 * the chosen doctor.
 */
let nextId = 0;
const waiting = new Map();

// The frame may run from file:// in the desktop app, where the origin is opaque.
export const send = (message) =>
  window.parent.postMessage({ ...message, channel: "cos-print-admin" }, location.protocol === "file:" ? "*" : location.origin);

window.addEventListener("message", (e) => {
  if (e.source !== window.parent || e.data?.channel !== "cos-print-admin" || e.data.type !== "reply") return;
  const call = waiting.get(e.data.id);
  if (!call) return;
  waiting.delete(e.data.id);
  if (e.data.error) call.reject(new Error(e.data.error));
  else call.resolve(e.data.data);
});

export function request(path, options = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    waiting.set(id, { resolve, reject });
    send({ type: "request", id, path, method: options.method || "GET", body: options.body });
  });
}

// Used only by the retired per-doctor pad layout.
export const apiBase = () => "";
export const getToken = () => "";
export const getSession = () => null;
export const authFetch = () => Promise.reject(new Error("Not available in the admin panel"));
