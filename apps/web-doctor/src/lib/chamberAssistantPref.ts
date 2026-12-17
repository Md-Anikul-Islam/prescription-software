/** Per-chamber: does this doctor rely on an assistant for intake? */
const KEY = "cos.doctor.chamberHasAssistant.v1";
/** Per-chamber + calendar day: is the assistant at the desk today? */
const PRESENT_KEY = "cos.doctor.assistantPresentToday.v1";

export type ChamberAssistantMode = "yes" | "no" | "unset";

type Store = Record<string, boolean>;
type PresentStore = Record<string, { date: string; present: boolean }>;

function todayKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function readStore(): Store {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "{}") as Store;
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

function readPresentStore(): PresentStore {
  try {
    const raw = JSON.parse(localStorage.getItem(PRESENT_KEY) || "{}") as PresentStore;
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

export function loadChamberHasAssistant(chamberId: string): ChamberAssistantMode {
  if (!chamberId) return "unset";
  const v = readStore()[chamberId];
  if (v === true) return "yes";
  if (v === false) return "no";
  return "unset";
}

export function saveChamberHasAssistant(chamberId: string, hasAssistant: boolean): void {
  if (!chamberId) return;
  const next = { ...readStore(), [chamberId]: hasAssistant };
  localStorage.setItem(KEY, JSON.stringify(next));
}

/** `true` / `false` for today; `null` if never set for this chamber today (defaults to present). */
export function loadAssistantPresentToday(chamberId: string): boolean | null {
  if (!chamberId) return null;
  const row = readPresentStore()[chamberId];
  if (!row || row.date !== todayKey()) return null;
  return row.present;
}

export function saveAssistantPresentToday(chamberId: string, present: boolean): void {
  if (!chamberId) return;
  const next = { ...readPresentStore(), [chamberId]: { date: todayKey(), present } };
  localStorage.setItem(PRESENT_KEY, JSON.stringify(next));
}

/**
 * Doctor does reception intake (register / find / serial / fee / vitals) when:
 * - this chamber has no assistant, or
 * - the assistant is marked not present today.
 * Otherwise intake stays on the Assistant desk; doctor only picks waiting serials to chart.
 */
export function doctorDoesOwnIntake(chamberId: string): boolean {
  const mode = loadChamberHasAssistant(chamberId);
  if (mode === "no") return true;
  if (mode !== "yes") return false;
  return loadAssistantPresentToday(chamberId) === false;
}
