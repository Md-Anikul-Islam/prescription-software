/** Public verify screens can match a patient without exposing the full number. */
export function maskPhone(phone?: string | null): string | null {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length <= 4) return "••••";
  return `••••${digits.slice(-4)}`;
}
