import type {
  Appointment,
  Chamber,
  DoctorSession,
  HelperAskResult,
  HelperContact,
  HelperMessage,
  LibraryItem,
  LibraryKind,
  MedicineHit,
  Patient,
  Prescription,
  StoredLine,
  QueueRow,
} from "./types";
import { createSession } from "../../../shared/session.mjs";
import { recordError } from "../lib/errorJournal";

const SESSION_KEY = "cos.doctor.session";

const PENICILLIN_RE =
  /\b(penicillin|amoxicillin|ampicillin|flucloxacillin|cloxacillin|piperacillin|benzathine|phenoxymethylpenicillin)\b/i;

function clinicalTags(generic: string, system?: string, form?: string): string[] {
  const tags = [system, form].filter(Boolean) as string[];
  if (PENICILLIN_RE.test(String(generic || ""))) tags.push("penicillin");
  if (/\bibuprofen\b/i.test(String(generic || ""))) tags.push("nsaid");
  if (/\bsulfa|sulfamethoxazole|co-?trimoxazole\b/i.test(String(generic || ""))) {
    tags.push("sulfa");
  }
  return tags;
}

export function apiBase(): string {
  if (typeof window !== "undefined" && window.CLINICAL_OS_API_URL) {
    return String(window.CLINICAL_OS_API_URL).replace(/\/$/, "");
  }
  // Browser/dev: Vite `/api` proxy first (avoids cross-origin / private-network blocks).
  if (import.meta.env.DEV) return "/api";
  if (import.meta.env.VITE_API_URL) {
    return String(import.meta.env.VITE_API_URL).replace(/\/$/, "");
  }
  const meta = document.querySelector('meta[name="clinical-os-api"]');
  if (meta?.getAttribute("content")) {
    return String(meta.getAttribute("content")).replace(/\/$/, "");
  }
  return "http://127.0.0.1:3001";
}

const auth = createSession({
  app: "doctor",
  tokenKey: "cos.doctor.token",
  apiBase,
  onSignedOut: () => {
    clearAuth();
    window.dispatchEvent(new CustomEvent("cos:auth-expired"));
  },
});

/** fetch with the doctor's login, renewed when needed. A 401 answer means really signed out. */
export const authFetch = auth.fetch;

/** Whose login it is. To call the API use request() or authFetch(), which keep it fresh. */
export function getToken(): string {
  return auth.token();
}

export function getSession(): DoctorSession | null {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
  } catch {
    return null;
  }
}

/** Kept after sign-out so the sign-in screen can show this device's doctor their spotlight. */
const LAST_DOCTOR_KEY = "cos.doctor.lastDoctorId";

export function lastDoctorId(): string {
  try {
    return localStorage.getItem(LAST_DOCTOR_KEY) || "";
  } catch {
    return "";
  }
}

function setSession(session: DoctorSession | null) {
  const id = (session || getSession())?.doctor?.id;
  if (id) {
    try {
      localStorage.setItem(LAST_DOCTOR_KEY, id);
    } catch {
      /* storage full */
    }
  }
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  else localStorage.removeItem(SESSION_KEY);
}

export function isAuthed(): boolean {
  return !!getToken();
}

export function clearAuth() {
  auth.clear();
  localStorage.removeItem("cos.sync.token"); // written by older versions
  setSession(null);
  // Lazy import avoided circular init — dynamic clear of sponsor/org cache.
  void import("../lib/orgControls").then((m) => m.clearOrgPublicCache?.());
}

export async function request<T = unknown>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((options.headers as Record<string, string>) || {}),
  };
  // Public auth calls must not carry a stale JWT; a 401 there is a failed sign-in, not an expired session.
  const publicAuth = /^\/auth\/(login|otp\/request|bmdc\/verify|status)\b/.test(path);
  const method = String(options.method || "GET").toUpperCase();

  let res: Response;
  try {
    // Always bypass HTTP cache — a stale/wrong body (e.g. literal "en") was toast-spamming queue polls.
    res = await (publicAuth ? fetch : authFetch)(`${apiBase()}${path}`, { ...options, headers, cache: "no-store" });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    recordError({ source: "api", message: msg || "Failed to fetch", method, path });
    throw err instanceof Error ? err : new Error(msg);
  }

  if (res.status === 401) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    const apiMsg = Array.isArray(err.message) ? err.message.join(", ") : err.message;
    if (publicAuth) {
      const msg = apiMsg || "Sign-in failed";
      recordError({ source: "api", message: msg, method, path, status: 401 });
      throw new Error(msg);
    }
    clearAuth();
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("cos:auth-expired"));
    }
    const msg = "Session expired — sign in again";
    recordError({ source: "api", message: msg, method, path, status: 401 });
    throw new Error(msg);
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    const msg = Array.isArray(err.message) ? err.message.join(", ") : err.message;
    const finalMsg = msg || res.statusText || "API request failed";
    recordError({ source: "api", message: finalMsg, method, path, status: res.status });
    throw new Error(finalMsg);
  }
  if (res.status === 204) return null as T;
  const text = await res.text();
  if (!text) return null as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    const preview = text.trim().slice(0, 80);
    const msg = `Invalid API response for ${method} ${path}: ${preview || "(empty)"}`;
    recordError({ source: "api", message: msg, method, path, status: res.status });
    throw new Error(msg);
  }
}

function mapUserToDoctor(user: Record<string, unknown>) {
  return {
    id: String(user.id),
    name: String(user.fullName || ""),
    qualification: String(user.qualification || "MBBS"),
    bmdc: String(user.bmdcNumber || "—"),
    phone: String(user.phone || ""),
    email: String(user.email || ""),
    specialty: String(user.specialty || ""),
    role: String(user.role || ""),
    avatarUrl: String(user.avatarUrl || ""),
  };
}

function mapChambers(user: Record<string, unknown>): Chamber[] {
  const links = (user.chambers as Array<Record<string, unknown>>) || [];
  return links
    .map((uc, i) => {
      const c = (uc.chamber as Record<string, unknown>) || uc;
      if (c.isActive === false) return null;
      const lat = c.latitude == null || c.latitude === "" ? null : Number(c.latitude);
      const lon = c.longitude == null || c.longitude === "" ? null : Number(c.longitude);
      const radius =
        c.geoRadiusM == null || c.geoRadiusM === "" ? null : Number(c.geoRadiusM);
      return {
        id: String(c.id),
        name: String(c.name || ""),
        address: String(c.address || ""),
        phone: String(c.phone || ""),
        hours: String(c.hours || ""),
        fee: Number(c.feeBdt ?? 0),
        feeBdt: Number(c.feeBdt ?? 0),
        feeFollowupBdt: c.feeFollowupBdt == null ? null : Number(c.feeFollowupBdt),
        feeReportBdt: c.feeReportBdt == null ? null : Number(c.feeReportBdt),
        logoUrl: String(c.logoUrl || ""),
        padAccent: String(c.padAccent || "#0b5f4b"),
        paperDefault: String(c.paperDefault || "a5"),
        latitude: lat != null && Number.isFinite(lat) ? lat : null,
        longitude: lon != null && Number.isFinite(lon) ? lon : null,
        geoRadiusM: radius != null && Number.isFinite(radius) ? radius : null,
        active: i === 0 || !!c.isActive,
        isActive: c.isActive !== false,
      };
    })
    .filter((c): c is Chamber => c != null);
}

function mapPatient(p: Record<string, unknown> | null): Patient | null {
  if (!p) return null;
  return {
    id: String(p.id),
    patientNo: p.patientNo ? Number(p.patientNo) : null,
    name: String(p.name || ""),
    nameBn: String(p.nameBn || ""),
    ageYears: (p.ageYears as number | null) ?? null,
    sex: String(p.sex || ""),
    phone: String(p.phone || ""),
    allergies: (p.allergies as string[]) || [],
    conditions: (p.conditions as string[]) || [],
    lastVisit: p.updatedAt ? String(p.updatedAt).slice(0, 10) : "",
    weightKg: (p.weightKg as number | null) ?? null,
    heightCm: (p.heightCm as number | null) ?? null,
    bloodGroup: String(p.bloodGroup || ""),
    address: String(p.address || ""),
    chronicMeds: (p.chronicMeds as string[]) || [],
    referredBy: (p.referredBy as string[]) || [],
    chamberId: p.chamberId ? String(p.chamberId) : null,
  };
}

export function mapQueueRow(row: Record<string, unknown>): QueueRow {
  const vitals = (row.vitalsJson || row.vitals || null) as Record<string, unknown> | null;
  return {
    id: String(row.id),
    serial: Number(row.serial),
    status: String(row.status || ""),
    feeBdt: (row.feeBdt as number | null) ?? null,
    patientId: String(row.patientId || (row.patient as { id?: string })?.id || ""),
    patient: mapPatient((row.patient as Record<string, unknown>) || null),
    vitals,
    checkedInAt: row.createdAt
      ? new Date(String(row.createdAt)).toLocaleTimeString("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
        })
      : "—",
    chamberId: String(row.chamberId || ""),
    visitType: row.visitType === "followup" || row.visitType === "report" ? row.visitType : "new",
    queuedAt: row.createdAt ? String(row.createdAt) : undefined,
    calledAt: row.calledAt ? String(row.calledAt) : null,
    callCount: Number(row.callCount) || 0,
  };
}

/** Trimmed text of a stored value, "" when there is none. */
const text = (v: unknown) => (v == null ? "" : String(v).trim());

/** Medicine lines from the server (or the offline copy), exactly as stored. */
export function storedLines(raw: unknown): StoredLine[] {
  return ((raw as Array<Record<string, unknown>> | undefined) ?? []).map((l) => ({
    ...(l.medicineId ? { medicineId: String(l.medicineId) } : {}),
    brand: text(l.brand),
    generic: text(l.generic),
    strength: text(l.strength),
    dose: text(l.dose),
    frequency: text(l.frequency),
    duration: text(l.duration),
    note: text(l.instructionsBn) || text(l.instructions),
  }));
}

function mapPrescription(rx: Record<string, unknown>): Prescription {
  const lines = (rx.lines as Array<Record<string, unknown>>) || [];
  const patientRaw = rx.patient as Record<string, unknown> | undefined;
  return {
    id: String(rx.id),
    patientId: String(rx.patientId),
    chamberId: String(rx.chamberId),
    status: String(rx.status || "").toLowerCase(),
    chiefComplaint: String(rx.chiefComplaint || ""),
    diagnosis: String(rx.diagnosis || ""),
    advice: String(rx.advice || ""),
    adviceBn: String(rx.adviceBn || ""),
    followUpDate: (() => {
      const raw = rx.followUpDate ? String(rx.followUpDate).trim() : "";
      // ISO timestamps become yyyy-mm-dd; phrases like "in 7 days" stay whole.
      return /^\d{4}-\d{2}-\d{2}T/.test(raw) ? raw.slice(0, 10) : raw;
    })(),
    authoredOn: String(rx.signedAt || rx.createdAt || new Date().toISOString()),
    shareToken: rx.shareToken ? String(rx.shareToken) : undefined,
    verifyCode: rx.verifyCode ? String(rx.verifyCode) : undefined,
    content: rx.content && typeof rx.content === "object" ? (rx.content as Record<string, unknown>) : undefined,
    patient: patientRaw
      ? {
          id: String(patientRaw.id || rx.patientId || ""),
          name: String(patientRaw.name || ""),
          phone: patientRaw.phone != null ? String(patientRaw.phone) : undefined,
        }
      : undefined,
    lines: storedLines(rx.lines),
    medications: lines.map((l, i) => ({
      drugId: String(l.medicineId || l.externalId || `line-${i}`),
      medicineId: l.medicineId ? String(l.medicineId) : undefined,
      brand: String(l.brand || ""),
      generic: String(l.generic || ""),
      strength: String(l.strength || ""),
      dose: String(l.dose || ""),
      frequency: String(l.frequency || "Once daily"),
      durationDays: parseInt(String(l.duration || "").replace(/\D/g, ""), 10) || 5,
      instruction: String(l.instructions || ""),
      instructionBn: String(l.instructionsBn || ""),
    })),
  };
}

export async function authStatus() {
  return request<{ otp?: { mode?: string }; bmdc?: { mode?: string } }>("/auth/status");
}

export async function requestOtp(phone: string) {
  return request<{
    channels?: string[];
    dryRun?: boolean;
    demoHint?: string;
    emailSent?: boolean;
    expiresInSec?: number;
  }>("/auth/otp/request", {
    method: "POST",
    body: JSON.stringify({ phone }),
  });
}

export async function verifyBmdc(bmdc: string, phone: string) {
  return request<{ ok?: boolean; reason?: string }>("/auth/bmdc/verify", {
    method: "POST",
    body: JSON.stringify({ bmdc, phone }),
  });
}

export async function login(credentials: {
  phone: string;
  bmdc: string;
  otp?: string;
  password?: string;
}): Promise<DoctorSession> {
  const body: Record<string, string> = {
    phone: credentials.phone,
    bmdc: credentials.bmdc,
  };
  if (credentials.password?.trim()) body.password = credentials.password.trim();
  else if (credentials.otp?.trim()) body.otp = credentials.otp.trim();
  const data = await request<{ accessToken: string; expiresInSec?: number; refreshToken?: string; auth?: Record<string, unknown> }>(
    "/auth/login",
    {
      method: "POST",
      credentials: "include",
      body: JSON.stringify({ ...body, ...auth.loginFields() }),
    }
  );
  await auth.save(data);
  const me = await request<Record<string, unknown>>("/auth/me");
  if (me.role !== "DOCTOR") {
    logout();
    throw new Error("Doctor access required");
  }
  const chambers = mapChambers(me);
  const session: DoctorSession = {
    user: me,
    doctor: mapUserToDoctor(me),
    chambers,
    activeChamberId: chambers[0]?.id || null,
    loggedInAt: new Date().toISOString(),
    auth: data.auth || null,
  };
  setSession(session);
  return session;
}

export async function refreshSession(): Promise<DoctorSession | null> {
  if (!getToken()) return null;
  const me = await request<Record<string, unknown>>("/auth/me");
  if (me.role !== "DOCTOR") {
    clearAuth();
    return null;
  }
  const chambers = mapChambers(me);
  const prev = getSession();
  const session: DoctorSession = {
    user: me,
    doctor: mapUserToDoctor(me),
    chambers,
    activeChamberId:
      prev?.activeChamberId && chambers.some((c) => c.id === prev.activeChamberId)
        ? prev.activeChamberId
        : chambers[0]?.id || null,
    loggedInAt: prev?.loggedInAt || new Date().toISOString(),
    auth: prev?.auth || null,
  };
  setSession(session);
  return session;
}

/** Self-service profile — name / email / specialty / avatar. Phone + BMDC stay locked on the API. */
export async function updateMyProfile(body: {
  fullName?: string;
  email?: string;
  specialty?: string;
  avatarUrl?: string | null;
}): Promise<DoctorSession> {
  const me = await request<Record<string, unknown>>("/auth/me", {
    method: "PATCH",
    body: JSON.stringify(body),
  });
  const chambers = mapChambers(me);
  const prev = getSession();
  const session: DoctorSession = {
    user: me,
    doctor: mapUserToDoctor(me),
    chambers,
    activeChamberId:
      prev?.activeChamberId && chambers.some((c) => c.id === prev.activeChamberId)
        ? prev.activeChamberId
        : chambers[0]?.id || null,
    loggedInAt: prev?.loggedInAt || new Date().toISOString(),
    auth: prev?.auth || null,
  };
  setSession(session);
  return session;
}

export function logout() {
  auth.logout();
  clearAuth();
}

export type Device = { id: string; app: string | null; deviceName: string | null; createdAt: string; lastUsedAt: string; current: boolean };

/** Where this doctor is signed in. */
export const listDevices = () => request<Device[]>("/auth/sessions");
export const signOutDevice = (id: string) => request(`/auth/sessions/${id}`, { method: "DELETE" });

/** Signs out everywhere, this device included. */
export async function logoutAll() {
  await request("/auth/logout-all", { method: "POST" });
  clearAuth();
}

export function activeChamberId(): string | null {
  const session = getSession();
  return session?.activeChamberId || session?.chambers?.[0]?.id || null;
}

export function setActiveChamberId(id: string): string | null {
  const session = getSession();
  if (!session || !id) return null;
  if (session.chambers.length && !session.chambers.some((c) => c.id === id)) return null;
  const next = { ...session, activeChamberId: id };
  setSession(next);
  return id;
}

export async function searchMedicines(query: string, limit = 12): Promise<MedicineHit[]> {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  params.set("limit", String(limit));
  const specialty = getSession()?.doctor?.specialty?.trim();
  if (specialty) params.set("discipline", specialty);
  const rows = await request<Array<Record<string, unknown>>>(`/medicines/search?${params}`);
  return rows.map((m) => ({
    id: String(m.externalId || m.id),
    medicineId: String(m.id),
    brand: String(m.brand || ""),
    generic: String(m.generic || ""),
    strength: String(m.strength || ""),
    form: String(m.form || ""),
    company: String(m.company || ""),
    dar: String(m.dar || ""),
    system: String(m.system || ""),
    useFor: String(m.useFor || ""),
    priceBdt: (m.priceBdt as number | null) ?? null,
    tags: clinicalTags(String(m.generic || ""), String(m.system || ""), String(m.form || "")),
    ...(m.sponsored ? { sponsored: true } : {}),
  }));
}

export type PatientSearchPage = {
  items: Patient[];
  total: number;
  page: number;
  take: number;
  pageCount: number;
};

export async function searchPatients(
  q: string,
  opts: { page?: number; take?: number } = {}
): Promise<PatientSearchPage> {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  params.set("page", String(opts.page || 1));
  params.set("take", String(opts.take || 25));
  const raw = await request<Record<string, unknown> | Array<Record<string, unknown>>>(
    `/patients?${params}`
  );
  const rows = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as { items?: unknown }).items)
      ? ((raw as { items: Array<Record<string, unknown>> }).items)
      : [];
  const items = rows.map((p) => mapPatient(p)!).filter(Boolean) as Patient[];
  if (Array.isArray(raw)) {
    return {
      items,
      total: items.length,
      page: 1,
      take: items.length || opts.take || 25,
      pageCount: 1,
    };
  }
  const take = Number((raw as { take?: number }).take) || opts.take || 25;
  const total = Number((raw as { total?: number }).total) || items.length;
  const page = Number((raw as { page?: number }).page) || opts.page || 1;
  return {
    items,
    total,
    page,
    take,
    pageCount:
      Number((raw as { pageCount?: number }).pageCount) ||
      Math.max(1, Math.ceil(total / take)),
  };
}

export async function getPatient(id: string): Promise<Patient | null> {
  return mapPatient(await request<Record<string, unknown>>(`/patients/${id}`));
}

/** The patient whose barcode was scanned ("P000123"). */
export async function getPatientByCode(code: string): Promise<Patient> {
  return mapPatient(await request<Record<string, unknown>>(`/patients/by-code/${encodeURIComponent(code.trim())}`))!;
}

/** One of the doctor's own patients, for the Patients list. */
export type MyPatient = Patient & {
  /** Last prescription or serial with this doctor; null when only registered. */
  lastSeenAt: string | null;
  lastDiagnosis: string;
  prescriptionCount: number;
  /** yyyy-mm-dd */
  nextFollowUp: string | null;
};

export async function listMyPatients(
  q: string,
  opts: { page?: number; take?: number } = {}
): Promise<{ items: MyPatient[]; total: number; page: number; pageCount: number }> {
  const params = new URLSearchParams({ page: String(opts.page || 1), take: String(opts.take || 25) });
  if (q.trim()) params.set("q", q.trim());
  const res = await request<{ items: Array<Record<string, unknown>>; total: number; page: number; pageCount: number }>(
    `/patients/mine?${params}`
  );
  return {
    ...res,
    items: res.items.map((row) => ({
      ...mapPatient(row)!,
      lastSeenAt: row.lastSeenAt ? String(row.lastSeenAt) : null,
      lastDiagnosis: String(row.lastDiagnosis || ""),
      prescriptionCount: Number(row.prescriptionCount) || 0,
      nextFollowUp: row.nextFollowUp ? String(row.nextFollowUp) : null,
    })),
  };
}

/** Hides the patient everywhere; prescriptions and payments are kept. */
export const deletePatient = (id: string) => request(`/patients/${id}`, { method: "DELETE" });

type Named = { id: string; name: string } | null;

export type ChartPrescription = Prescription & {
  doctor: { id: string; fullName: string };
  chamber: Named;
};

export type ChartVisit = {
  id: string;
  serial: number;
  status: string;
  feeBdt: number | null;
  vitals: Record<string, unknown> | null;
  at: string;
  chamber: Named;
};

export type ChartFollowUp = {
  id: string;
  date: string;
  fromDay: string | null;
  status: string;
  prescriptionId: string | null;
  chamber: Named;
};

export type PatientChart = {
  patient: Patient;
  registeredAt: string;
  prescriptions: ChartPrescription[];
  visits: ChartVisit[];
  labs: LabObservation[];
  followUps: ChartFollowUp[];
};

/** Everything on one of the doctor's own patients, newest first. */
export async function getPatientChart(id: string): Promise<PatientChart> {
  type Row = Record<string, unknown>;
  const raw = await request<{ patient: Row; prescriptions: Row[]; visits: Row[]; labs: Row[]; followUps: ChartFollowUp[] }>(
    `/patients/${encodeURIComponent(id)}/chart`
  );
  return {
    patient: mapPatient(raw.patient)!,
    registeredAt: String(raw.patient.createdAt || ""),
    prescriptions: raw.prescriptions.map((rx) => ({
      ...mapPrescription(rx),
      // Older prescriptions hold words here ("in 14 days"), so it is kept whole.
      followUpDate: text(rx.followUpDate),
      doctor: rx.doctor as ChartPrescription["doctor"],
      chamber: (rx.chamber as Named) ?? null,
    })),
    visits: raw.visits.map((v) => ({
      id: String(v.id),
      serial: Number(v.serial),
      status: text(v.status),
      feeBdt: (v.feeBdt as number | null) ?? null,
      vitals: (v.vitalsJson as Row | null) ?? null,
      at: String(v.createdAt),
      chamber: (v.chamber as Named) ?? null,
    })),
    labs: raw.labs.map(mapLab),
    followUps: raw.followUps,
  };
}

export type PatientUpdateFields = Partial<{
  name: string;
  nameBn: string;
  phone: string;
  ageYears: number | null;
  sex: string;
  weightKg: number | null;
  heightCm: number | null;
  bloodGroup: string;
  address: string;
  chronicMeds: string[];
  allergies: string[];
  conditions: string[];
  referredBy: string[];
  chamberId: string | null;
}>;

/** Create a patient (doctor solo intake or assistant desk). */
export async function createPatient(body: {
  name: string;
  phone?: string;
  ageYears?: number;
  sex?: string;
  chamberId?: string;
  referredBy?: string[];
}): Promise<Patient> {
  const payload: Record<string, unknown> = {
    name: String(body.name || "").trim(),
  };
  if (body.phone?.trim()) payload.phone = body.phone.trim();
  if (body.ageYears != null && Number.isFinite(body.ageYears)) payload.ageYears = body.ageYears;
  if (body.sex?.trim()) payload.sex = body.sex.trim();
  if (body.chamberId) payload.chamberId = body.chamberId;
  if (body.referredBy?.length) payload.referredBy = body.referredBy;
  const row = await request<Record<string, unknown>>("/patients", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  const mapped = mapPatient(row);
  if (!mapped) throw new Error("Patient create returned empty");
  return mapped;
}

/** Assign today’s serial for a chamber (doctor or assistant). */
export async function createQueueItem(body: {
  chamberId: string;
  patientId: string;
  feeBdt?: number;
  vitalsJson?: Record<string, unknown>;
}): Promise<QueueRow> {
  const row = await request<Record<string, unknown>>("/queue", {
    method: "POST",
    body: JSON.stringify({
      chamberId: body.chamberId,
      patientId: body.patientId,
      feeBdt: body.feeBdt,
      vitalsJson: body.vitalsJson,
    }),
  });
  return mapQueueRow(row);
}

/** Referrers already used, most used first, for suggestions. */
export const listReferrers = () => request<string[]>("/patients/referrers");

/** PATCH clinical / demographic fields. Assistants cannot send allergies/conditions/chronicMeds. */
export async function updatePatient(id: string, fields: PatientUpdateFields): Promise<Patient | null> {
  const body: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (v !== undefined) body[k] = v;
  }
  return mapPatient(
    await request<Record<string, unknown>>(`/patients/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    })
  );
}

export type LabObservation = {
  id: string;
  patientId: string;
  code: string | null;
  name: string;
  value: string;
  unit: string | null;
  flag: string | null;
  observedAt: string;
  source: string;
  notes: string | null;
};

function mapLab(row: Record<string, unknown>): LabObservation {
  return {
    id: String(row.id),
    patientId: String(row.patientId),
    code: row.code != null ? String(row.code) : null,
    name: String(row.name || ""),
    value: String(row.value || ""),
    unit: row.unit != null ? String(row.unit) : null,
    flag: row.flag != null ? String(row.flag) : null,
    observedAt: String(row.observedAt || ""),
    source: String(row.source || "manual"),
    notes: row.notes != null ? String(row.notes) : null,
  };
}

export async function listPatientLabs(patientId: string): Promise<LabObservation[]> {
  const rows = await request<Array<Record<string, unknown>>>(
    `/patients/${encodeURIComponent(patientId)}/labs`
  );
  return (rows || []).map(mapLab);
}

export async function createPatientLab(
  patientId: string,
  body: {
    name: string;
    value: string;
    unit?: string;
    flag?: string;
    code?: string;
    notes?: string;
    observedAt?: string;
  }
): Promise<LabObservation> {
  const row = await request<Record<string, unknown>>(
    `/patients/${encodeURIComponent(patientId)}/labs`,
    { method: "POST", body: JSON.stringify(body) }
  );
  return mapLab(row);
}

export async function listQueue(chamberId: string): Promise<QueueRow[]> {
  if (!chamberId) return [];
  const rows = await request<Array<Record<string, unknown>>>(
    `/queue?chamberId=${encodeURIComponent(chamberId)}`
  );
  if (!Array.isArray(rows)) {
    throw new Error("Queue response was not a list — try Refresh");
  }
  return rows.map(mapQueueRow);
}

export async function updateQueueStatus(id: string, status: string) {
  return request(`/queue/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
}

export async function prescriptionsForPatient(patientId: string): Promise<Prescription[]> {
  const rows = await request<Array<Record<string, unknown>>>(
    `/prescriptions?patientId=${encodeURIComponent(patientId)}&take=30`
  );
  return rows.map(mapPrescription);
}

/** Doctor-scoped recent signed Rx (includes patient for follow-up due list). */
export async function listMyPrescriptions(take = 80): Promise<Prescription[]> {
  const limit = Math.min(Math.max(Number(take) || 80, 1), 100);
  const rows = await request<Array<Record<string, unknown>>>(
    `/prescriptions?take=${limit}`
  );
  if (!Array.isArray(rows)) {
    throw new Error("Prescription list response was not a list");
  }
  return rows.map(mapPrescription);
}

export async function signPrescription(payload: Record<string, unknown>): Promise<Prescription> {
  const rx = await request<Record<string, unknown>>("/prescriptions/sign", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return { ...mapPrescription(rx), followUp: rx.followUp as Prescription["followUp"] };
}

/** Booked follow-ups on a day (default today), or from `from` to `to` (A-01). */
export async function listAppointments(q: { chamberId?: string; date?: string; from?: string; to?: string; all?: string } = {}): Promise<Appointment[]> {
  const qs = new URLSearchParams(Object.entries(q).filter(([, v]) => !!v) as [string, string][]).toString();
  return request<Appointment[]>(`/appointments${qs ? `?${qs}` : ""}`);
}

export async function sharePrescription(id: string, opts: { channel?: string; phone?: string } = {}) {
  return request(`/prescriptions/${encodeURIComponent(id)}/share`, {
    method: "POST",
    body: JSON.stringify({
      channel: opts.channel || "sms",
      phone: opts.phone || undefined,
    }),
  });
}

export function patientShareUrl(shareToken: string): string {
  const base =
    window.CLINICAL_OS_PATIENT_URL ||
    import.meta.env.VITE_PATIENT_URL ||
    "http://127.0.0.1:5175";
  return `${String(base).replace(/\/$/, "")}/?token=${encodeURIComponent(shareToken)}`;
}

export async function probeHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${apiBase()}/health`, { signal: AbortSignal.timeout(2000) });
    return res.ok;
  } catch {
    return false;
  }
}

export async function listLibrary(opts: { kind?: LibraryKind | ""; q?: string } = {}): Promise<LibraryItem[]> {
  const params = new URLSearchParams();
  if (opts.kind) params.set("kind", opts.kind);
  if (opts.q) params.set("q", opts.q);
  const qs = params.toString();
  return request<LibraryItem[]>(`/library${qs ? `?${qs}` : ""}`);
}

export async function getLibraryItem(id: string): Promise<LibraryItem> {
  return request<LibraryItem>(`/library/${encodeURIComponent(id)}`);
}

export async function helperContacts(): Promise<HelperContact[]> {
  return request<HelperContact[]>("/helper/contacts");
}

export async function helperHistory(): Promise<HelperMessage[]> {
  return request<HelperMessage[]>("/helper/history");
}

export async function clearHelperHistory(): Promise<void> {
  await request("/helper/history", { method: "DELETE" });
}

export async function askHelper(
  message: string,
  replyMode: "text" | "voice" = "text",
  extras?: { errorSnippet?: string; clientFindings?: string[] }
): Promise<HelperAskResult> {
  return request<HelperAskResult>("/helper/ask", {
    method: "POST",
    body: JSON.stringify({
      message,
      replyMode,
      errorSnippet: extras?.errorSnippet,
      clientFindings: extras?.clientFindings,
    }),
  });
}

export async function diagnoseHelper(
  replyMode: "text" | "voice" = "text",
  extras?: { errorSnippet?: string; clientFindings?: string[]; message?: string }
): Promise<HelperAskResult> {
  return request<HelperAskResult>("/helper/diagnose", {
    method: "POST",
    body: JSON.stringify({
      replyMode,
      errorSnippet: extras?.errorSnippet,
      clientFindings: extras?.clientFindings,
      message: extras?.message || "Diagnose my system",
    }),
  });
}

/** Clinic assistant accounts (doctor-scoped on the API). */
export type StaffUser = {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  role: string;
  isActive: boolean;
  /** Has an app open now. */
  online?: boolean;
  chambers: Array<{ id: string; name: string }>;
};

export async function listAssistants(opts?: {
  q?: string;
  status?: "all" | "active" | "locked";
  page?: number;
  take?: number;
}): Promise<{ items: StaffUser[]; total: number; page: number; pageCount: number }> {
  const params = new URLSearchParams({
    role: "ASSISTANT",
    status: opts?.status || "all",
    page: String(opts?.page || 1),
    take: String(opts?.take || 50),
  });
  if (opts?.q?.trim()) params.set("q", opts.q.trim());
  return request(`/users?${params}`);
}

export async function createAssistant(body: {
  fullName: string;
  email?: string;
  phone?: string;
  password?: string;
  chamberIds?: string[];
}): Promise<StaffUser> {
  return request<StaffUser>("/users", {
    method: "POST",
    body: JSON.stringify({
      fullName: body.fullName,
      email: body.email || undefined,
      phone: body.phone || undefined,
      password: body.password || undefined,
      role: "ASSISTANT",
      chamberIds: body.chamberIds || [],
    }),
  });
}

export async function updateAssistant(
  id: string,
  body: {
    fullName?: string;
    email?: string;
    phone?: string;
    password?: string;
    isActive?: boolean;
    chamberIds?: string[];
  }
): Promise<StaffUser> {
  return request<StaffUser>(`/users/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export type CreateChamberBody = {
  name: string;
  address?: string;
  phone?: string;
  hours?: string;
  feeBdt?: number;
  feeFollowupBdt?: number | null;
  feeReportBdt?: number | null;
  padAccent?: string;
  paperDefault?: "a4" | "a5";
  logoUrl?: string;
  latitude?: number | null;
  longitude?: number | null;
  geoRadiusM?: number | null;
};

function mapChamberRow(row: Record<string, unknown>): Chamber {
  return {
    id: String(row.id),
    name: String(row.name || ""),
    address: String(row.address || ""),
    phone: String(row.phone || ""),
    hours: String(row.hours || ""),
    fee: Number(row.feeBdt ?? 0),
    feeBdt: Number(row.feeBdt ?? 0),
    feeFollowupBdt: row.feeFollowupBdt == null ? null : Number(row.feeFollowupBdt),
    feeReportBdt: row.feeReportBdt == null ? null : Number(row.feeReportBdt),
    logoUrl: String(row.logoUrl || ""),
    padAccent: String(row.padAccent || "#0b5f4b"),
    paperDefault: String(row.paperDefault || "a5"),
    latitude: row.latitude == null ? null : Number(row.latitude),
    longitude: row.longitude == null ? null : Number(row.longitude),
    geoRadiusM: row.geoRadiusM == null ? null : Number(row.geoRadiusM),
    active: row.isActive !== false,
    isActive: row.isActive !== false,
  };
}

export async function getClinicName(): Promise<{ id: string; name: string }> {
  return request("/chambers/clinic-name");
}

export async function renameClinic(name: string): Promise<{ id: string; name: string }> {
  return request("/chambers/clinic-name", {
    method: "PATCH",
    body: JSON.stringify({ name }),
  });
}

/** Doctor/admin create chamber. Doctor is auto-linked on the API. */
export async function createChamber(body: CreateChamberBody): Promise<Chamber> {
  const row = await request<Record<string, unknown>>("/chambers", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return mapChamberRow(row);
}

export async function updateChamber(id: string, body: CreateChamberBody): Promise<Chamber> {
  const row = await request<Record<string, unknown>>(`/chambers/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
  return mapChamberRow(row);
}

/** Soft-delete: deactivates chamber and unlinks it from this doctor. */
export async function deleteChamber(id: string): Promise<{ ok: boolean }> {
  return request(`/chambers/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export type ChamberDeskAssistant = {
  id: string;
  fullName: string;
};

export type ChamberDeskStatusDto = {
  chamberId: string;
  hasAssistant: boolean;
  assistantPresentToday: boolean;
  date: string;
  doctorDoesOwnIntake: boolean;
  assistants?: ChamberDeskAssistant[];
};

export async function getChamberDeskStatus(chamberId: string): Promise<ChamberDeskStatusDto> {
  return request(`/chambers/desk-status?chamberId=${encodeURIComponent(chamberId)}`);
}

export async function setChamberAssistantPresence(
  chamberId: string,
  present: boolean
): Promise<ChamberDeskStatusDto> {
  return request(`/chambers/assistant-presence`, {
    method: "PUT",
    body: JSON.stringify({ chamberId, present }),
  });
}
