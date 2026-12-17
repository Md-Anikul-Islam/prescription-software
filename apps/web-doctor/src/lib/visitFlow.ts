/** End-of-visit preferences (local only). */

const KEY = "cos.doctor.visitFlow.v1";

export type VisitFlowPrefs = {
  /** After Sign+print, open WhatsApp with the share link. */
  autoWhatsApp: boolean;
  /** After Sign+print, open the next waiting patient. */
  autoNextPatient: boolean;
  /**
   * When WhatsApp auto-open is on but the patient has no phone,
   * still open wa.me without a prefilled number (doctor picks contact).
   */
  whatsAppWithoutPhone: boolean;
};

const DEFAULTS: VisitFlowPrefs = {
  autoWhatsApp: true,
  autoNextPatient: true,
  /** Off by default — no phone means no WhatsApp / link forward. */
  whatsAppWithoutPhone: false,
};

export function loadVisitFlowPrefs(): VisitFlowPrefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<VisitFlowPrefs>;
    return {
      autoWhatsApp: parsed.autoWhatsApp !== false,
      autoNextPatient: parsed.autoNextPatient !== false,
      // Opt-in only: missing/false → do not open WA without a patient number.
      whatsAppWithoutPhone: parsed.whatsAppWithoutPhone === true,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveVisitFlowPrefs(next: Partial<VisitFlowPrefs>): VisitFlowPrefs {
  const merged = { ...loadVisitFlowPrefs(), ...next };
  try {
    localStorage.setItem(KEY, JSON.stringify(merged));
  } catch {
    /* ignore */
  }
  return merged;
}
