export interface DoctorProfile {
  id: string;
  name: string;
  qualification: string;
  bmdc: string;
  phone: string;
  email: string;
  specialty: string;
  role: string;
  /** Profile photo (data URL or https) */
  avatarUrl: string;
}

export interface Chamber {
  id: string;
  name: string;
  address: string;
  phone: string;
  hours: string;
  fee: number;
  /** New-patient fee. */
  feeBdt: number;
  /** Follow-up and report fees; null = same as feeBdt. */
  feeFollowupBdt: number | null;
  feeReportBdt: number | null;
  logoUrl: string;
  padAccent: string;
  paperDefault: string;
  /** WGS84 — used for online auto chamber select */
  latitude: number | null;
  longitude: number | null;
  /** Metres; default 2000 when unset on server */
  geoRadiusM: number | null;
  active: boolean;
  isActive: boolean;
}

export interface DoctorSession {
  user: Record<string, unknown>;
  doctor: DoctorProfile;
  chambers: Chamber[];
  activeChamberId: string | null;
  loggedInAt: string;
  auth?: Record<string, unknown> | null;
}

export interface Patient {
  id: string;
  /** Permanent number, printed as a barcode (patients/patientCode.ts). Missing on a patient registered offline. */
  patientNo?: number | null;
  name: string;
  nameBn: string;
  ageYears: number | null;
  sex: string;
  phone: string;
  allergies: string[];
  conditions: string[];
  lastVisit: string;
  weightKg?: number | null;
  heightCm?: number | null;
  bloodGroup: string;
  address: string;
  chronicMeds: string[];
  /** Who sent the patient; several allowed. */
  referredBy?: string[];
  /** Home chamber; staff can move the patient. */
  chamberId?: string | null;
}

export interface QueueRow {
  id: string;
  serial: number;
  status: string;
  feeBdt: number | null;
  patientId: string;
  patient: Patient | null;
  vitals: Record<string, unknown> | null;
  checkedInAt: string;
  chamberId: string;
  /** New, follow-up or report: chosen by staff, else worked out by the API from past prescriptions. */
  visitType?: "new" | "followup" | "report";
  /** ISO time the patient joined the queue. */
  queuedAt?: string;
  /** ISO time of the last call into the room. */
  calledAt?: string | null;
  callCount?: number;
}

export interface MedicineHit {
  id: string;
  medicineId: string;
  brand: string;
  generic: string;
  strength: string;
  form: string;
  company: string;
  dar: string;
  system: string;
  useFor: string;
  priceBdt?: number | null;
  tags: string[];
}

export type LibraryKind = "GUIDELINE" | "ANATOMY" | "JOURNAL" | "HOWTO" | "CASE_STUDY";

export type LibraryFigure = {
  src: string;
  caption?: string;
  credit?: string;
};

export type LibraryMeta = {
  author?: string;
  source?: string;
  doi?: string;
  specialty?: string;
  previewUrl?: string;
  downloadUrl?: string;
  /** Interactive 3D kit id, including BodyParts3D system kits and atlas. */
  modelKit?: string;
  embedUrl?: string;
  /** Magazine-style cover / hero image (path or URL). */
  heroImage?: string;
  /** Optional gallery shown in the in-app reader. */
  figures?: LibraryFigure[];
  /** Short clinical takeaways rail. */
  keyPoints?: string[];
  /** Estimated minutes to read. */
  readingMinutes?: number;
  [key: string]: unknown;
};

export interface LibraryItem {
  id: string;
  kind: LibraryKind;
  title: string;
  summary: string;
  body: string;
  tags: string[];
  coverAccent: string;
  sourceUrl: string | null;
  meta?: LibraryMeta | null;
  published: boolean;
  sortOrder: number;
  updatedAt?: string;
}

export interface HelperContact {
  id: string;
  fullName: string;
  role: string;
  phone: string | null;
  email: string | null;
  label: string;
}

export interface HelperMessage {
  id: string;
  role: "user" | "assistant" | string;
  content: string;
  replyMode: string;
  meta?: Record<string, unknown> | null;
  createdAt: string;
}

export interface HelperFinding {
  code: string;
  title: string;
  plain: string;
  whatToDo: string;
  severity: "ok" | "warn" | "bad";
}

export interface HelperAskResult {
  reply: HelperMessage;
  speak: boolean;
  contacts: HelperContact[];
  libraryHits: Array<{ id: string; title: string; kind: string; summary?: string }>;
  steps: string[];
  suggestions?: string[];
  findings?: HelperFinding[];
  checks?: Array<{ name: string; ok: boolean; detail: string }>;
  intent: string;
}

export interface RxLineDraft {
  key: string;
  medicineId?: string;
  brand: string;
  generic: string;
  strength: string;
  /** DGDA form (Tablet, Syrup, Injection…) — drives canonical dose units. */
  form?: string;
  dose: string;
  frequency: string;
  durationDays: number;
  instruction: string;
  /** Bengali instruction for pad/print when Language = বাংলা. */
  instructionBn?: string;
}

/** What saving did to the visit's follow-up appointment (A-01). */
export type FollowUpResult = { status: "booked" | "cancelled" | "none"; date?: string };

/** Mirrors apps/api/src/appointments/status.ts. */
export type AppointmentStatus = "confirmed" | "room_in" | "completed" | "followup" | "no_show" | "cancelled";

/** A booked visit (GET /appointments): a follow-up from a prescription, or booked directly. */
export type Appointment = {
  id: string;
  date: string;
  /** The visit that set this follow-up; null when booked directly. */
  fromDay: string | null;
  status: AppointmentStatus;
  time: string | null;
  visitType: "new" | "followup" | "report";
  /** Visit fee agreed at booking, in taka. */
  feeBdt: number | null;
  /** Taka off the fee; 0 = none. */
  discountBdt: number;
  note: string;
  /** Already has a serial on that day. */
  arrived: boolean;
  chamberId?: string | null;
  prescriptionId: string | null;
  patient: { id: string; name: string; nameBn?: string | null; phone?: string | null; ageYears?: number | null; sex?: string | null };
  doctor: { id: string; fullName: string };
};

/** A medicine line as it was stored: nothing filled in when a field is missing. */
export type StoredLine = {
  medicineId?: string;
  brand: string;
  generic: string;
  strength: string;
  dose: string;
  frequency: string;
  duration: string;
  note: string;
};

export interface Prescription {
  id: string;
  /** Only on the answer to signing. */
  followUp?: FollowUpResult;
  patientId: string;
  chamberId: string;
  status: string;
  chiefComplaint: string;
  diagnosis: string;
  advice: string;
  adviceBn: string;
  followUpDate: string;
  authoredOn: string;
  shareToken?: string;
  verifyCode?: string;
  /** Structured content (schemaVersion 2) when signed from the new editor. */
  content?: Record<string, unknown>;
  patient?: { id: string; name: string; phone?: string };
  lines: StoredLine[];
  /** The same lines for the classic workbench, which fills in a missing frequency or duration. Use `lines`. */
  medications: Array<{
    drugId: string;
    medicineId?: string;
    brand: string;
    generic: string;
    strength: string;
    dose: string;
    frequency: string;
    durationDays: number;
    instruction: string;
    instructionBn?: string;
  }>;
}
