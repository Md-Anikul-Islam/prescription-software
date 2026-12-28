const DEV_SECRET = "dev-secret";
const MIN_LENGTH = 32;

/** The signing secret. In production, refuses missing, published or short values. */
export function resolveJwtSecret(secret: string | undefined, nodeEnv: string | undefined): string {
  const value = (secret || "").trim();
  if ((nodeEnv || "").toLowerCase() !== "production") return value || DEV_SECRET;
  if (!value || value === DEV_SECRET || value.startsWith("change-me") || value.length < MIN_LENGTH) {
    throw new Error(
      `JWT_SECRET must be a private random value of at least ${MIN_LENGTH} characters in production (openssl rand -base64 48)`
    );
  }
  return value;
}
