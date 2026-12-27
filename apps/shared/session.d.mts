export type SignIn = { accessToken: string; expiresInSec?: number; refreshToken?: string };

export type Session = {
  /** The access token as it is now, "" when signed out. */
  token(): string;
  save(signIn: SignIn): Promise<void>;
  /** Forgets the login on this device only. */
  clear(): void;
  loginFields(): { app?: string; keep?: "token" };
  /** fetch, signed in. A 401 answer means really signed out; no connection throws. */
  fetch(url: string, init?: Omit<RequestInit, "headers"> & { headers?: Record<string, string> }): Promise<Response>;
  /** Forgets the login and ends it on the server. */
  logout(): void;
};

export function createSession(options: {
  app: "doctor" | "assistant" | "admin";
  tokenKey: string;
  apiBase: () => string;
  /** The server ended the login. */
  onSignedOut?: () => void;
}): Session;
