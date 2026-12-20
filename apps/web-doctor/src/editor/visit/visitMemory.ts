/** The patient open on the Rx editor, kept for this browser tab. */
export type RememberedVisit = {
  doctorId: string;
  chamberId: string | null;
  patientId: string;
};

const keyFor = (doctorId: string) => `cos.rx.openVisit.${doctorId}`;

export function rememberOpenVisit(visit: RememberedVisit) {
  try {
    sessionStorage.setItem(keyFor(visit.doctorId), JSON.stringify(visit));
  } catch {
    /* private mode */
  }
}

export function readOpenVisit(doctorId: string, chamberId: string | null): RememberedVisit | null {
  try {
    const raw = sessionStorage.getItem(keyFor(doctorId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as RememberedVisit;
    if (!parsed?.patientId || parsed.doctorId !== doctorId) return null;
    if ((parsed.chamberId || null) !== (chamberId || null)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function forgetOpenVisit(doctorId: string) {
  try {
    sessionStorage.removeItem(keyFor(doctorId));
  } catch {
    /* private mode */
  }
}
