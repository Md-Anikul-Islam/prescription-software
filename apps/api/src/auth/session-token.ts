import { createHash, createHmac, randomBytes } from "node:crypto";

/** "<session id>.<secret>" */
export type RefreshToken = string;

export const newRefreshToken = (sessionId: string): RefreshToken => `${sessionId}.${randomBytes(32).toString("base64url")}`;

export const hashToken = (token: RefreshToken) => createHash("sha256").update(token).digest("hex");

export function sessionIdOf(token: unknown): string | null {
  const m = typeof token === "string" ? /^([0-9a-f-]{36})\.[\w-]{43}$/.exec(token) : null;
  return m ? m[1] : null;
}

/**
 * The token that replaces this one. Always the same for the same token, so when
 * the answer is lost on a bad connection the device can ask again.
 */
export function nextToken(token: RefreshToken, serverSecret: string): RefreshToken {
  return `${sessionIdOf(token)}.${createHmac("sha256", serverSecret).update(`refresh:${token}`).digest("base64url")}`;
}

export type SessionState = { tokenHash: string | null; previousHash: string | null; confirmed: boolean; rotatedAt: Date };

/** Several tabs may ask at the same moment. */
const TOGETHER_MS = 30_000;

/**
 * What to do with a token:
 * - rotate: it is the current one
 * - repeat: it was just replaced, and the device has not shown that it got the new one
 * - stolen: it was replaced and the new one is in use, so two devices hold it
 */
export function judge(s: SessionState, hash: string, now = Date.now()): "rotate" | "repeat" | "stolen" {
  if (s.tokenHash === hash) return "rotate";
  if (s.previousHash === hash && (!s.confirmed || now - s.rotatedAt.getTime() < TOGETHER_MS)) return "repeat";
  return "stolen";
}

/** "Chrome on Windows", for the list of devices. */
export function deviceName(userAgent: string | undefined): string {
  const ua = userAgent || "";
  const has = (r: RegExp) => r.test(ua);
  const app = has(/Electron/i) ? "Desktop app" : has(/Edg/i) ? "Edge" : has(/OPR/i) ? "Opera" : has(/Firefox/i) ? "Firefox" : has(/Chrome/i) ? "Chrome" : has(/Safari/i) ? "Safari" : "Browser";
  const os = has(/Android/i) ? "Android" : has(/iPhone|iPad/i) ? "iPhone or iPad" : has(/Windows/i) ? "Windows" : has(/Mac OS/i) ? "Mac" : has(/Linux/i) ? "Linux" : "";
  return os ? `${app} on ${os}` : app;
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  for (const part of (header || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}
