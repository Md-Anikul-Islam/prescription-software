import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** SSLCommerz hosted checkout accepts 10.00–500000.00 BDT. */
export const SSLCOMMERZ_MIN_BDT = 10;
export const SSLCOMMERZ_MAX_BDT = 500000;

export type SslcommerzConfig = {
  sandbox: boolean;
  storeId: string;
  storePasswd: string;
  initUrl: string;
  validateUrl: string;
  /** Looks a payment up by our own transaction ID. */
  queryUrl: string;
};

export function sslcommerzConfig(env: NodeJS.ProcessEnv = process.env): SslcommerzConfig {
  const sandbox = String(env.SSLCOMMERZ_SANDBOX || "true").toLowerCase() !== "false";
  const storeId = (env.SSLCOMMERZ_STORE_ID || (sandbox ? "testbox" : "")).trim();
  const storePasswd = (env.SSLCOMMERZ_STORE_PASSWD || (sandbox ? "qwerty" : "")).trim();
  return {
    sandbox,
    storeId,
    storePasswd,
    initUrl: sandbox
      ? "https://sandbox.sslcommerz.com/gwprocess/v4/api.php"
      : "https://securepay.sslcommerz.com/gwprocess/v4/api.php",
    validateUrl: sandbox
      ? "https://sandbox.sslcommerz.com/validator/api/validationserverAPI.php"
      : "https://securepay.sslcommerz.com/validator/api/validationserverAPI.php",
    queryUrl: `https://${sandbox ? "sandbox" : "securepay"}.sslcommerz.com/validator/api/merchantTransIDvalidationAPI.php`,
  };
}

export function gatewayReady(cfg: SslcommerzConfig = sslcommerzConfig()): boolean {
  return Boolean(cfg.storeId && cfg.storePasswd);
}

/** SSLCommerz tran_id is limited to 30 characters. */
export function newTranId(): string {
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = randomBytes(5).toString("hex").toUpperCase();
  return `COS${stamp}${rand}`.slice(0, 30);
}

export function formatAmountBdt(amountBdt: number): string {
  return Number(amountBdt).toFixed(2);
}

export function amountMatches(expectedBdt: number, reported: unknown): boolean {
  const n = Number(reported);
  if (!Number.isFinite(n)) return false;
  return Math.abs(n - expectedBdt) < 0.02;
}

export function hashCheckoutToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function newCheckoutToken(): string {
  return randomBytes(24).toString("hex");
}

export function checkoutTokenMatches(token: string, hash: string | null | undefined): boolean {
  if (!token || !hash) return false;
  const got = Buffer.from(hashCheckoutToken(token), "hex");
  const want = Buffer.from(hash, "hex");
  if (got.length !== want.length) return false;
  return timingSafeEqual(got, want);
}

export function publicApiBase(env: NodeJS.ProcessEnv = process.env): string {
  return String(env.PUBLIC_API_URL || `http://127.0.0.1:${env.API_PORT || 3001}`).replace(/\/$/, "");
}

export function publicStoreBase(env: NodeJS.ProcessEnv = process.env): string {
  return String(env.PUBLIC_STORE_URL || "http://127.0.0.1:5180").replace(/\/$/, "");
}

export function publicDoctorBase(env: NodeJS.ProcessEnv = process.env): string {
  return String(env.PUBLIC_DOCTOR_URL || "http://127.0.0.1:5177").replace(/\/$/, "");
}

export function returnUrl(
  target: string,
  result: "success" | "fail" | "cancel" | "review",
  tranId: string
): string {
  const q = `pay=${encodeURIComponent(result)}&tran=${encodeURIComponent(tranId)}`;
  if (target === "doctor") return `${publicDoctorBase()}/#/billing?${q}`;
  return `${publicStoreBase()}/?${q}`;
}
