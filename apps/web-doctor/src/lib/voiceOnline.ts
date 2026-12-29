/** Chrome/Edge speech runs online: tell the user when this device has no internet. */

export const VOICE_OFFLINE_MESSAGE = "No internet connection. Your device must be connected to the internet to use voice input.";

const PROBES = ["https://www.gstatic.com/generate_204", "https://www.cloudflare.com/cdn-cgi/trace"];
let onlineAt = 0;

export function alertVoiceOffline(): void {
  onlineAt = 0;
  window.alert(VOICE_OFFLINE_MESSAGE);
}

/** True when the desktop speech helper reported a network failure. */
export const isVoiceNetworkError = (error?: string) => /internet connection/i.test(error ?? "");

/** False, after an alert, when the device cannot reach the internet. */
export async function requireVoiceOnline(): Promise<boolean> {
  if (!navigator.onLine) {
    alertVoiceOffline();
    return false;
  }
  if (Date.now() - onlineAt < 30_000) return true;
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 2500);
  try {
    // A LAN without internet still reports navigator.onLine.
    await new Promise<void>((resolve, reject) => {
      let left = PROBES.length;
      for (const u of PROBES) {
        fetch(`${u}?t=${Date.now()}`, { mode: "no-cors", cache: "no-store", signal: ctrl.signal }).then(
          () => resolve(),
          () => --left === 0 && reject(new Error("offline")),
        );
      }
    });
    onlineAt = Date.now();
    return true;
  } catch {
    alertVoiceOffline();
    return false;
  } finally {
    window.clearTimeout(timer);
    ctrl.abort();
  }
}
