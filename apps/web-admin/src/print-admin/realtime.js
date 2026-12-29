/** Admin gets no per-doctor signals: look again when the window is focused. */
export function onSignal(_types, run) {
  window.addEventListener("focus", run);
  return () => window.removeEventListener("focus", run);
}
