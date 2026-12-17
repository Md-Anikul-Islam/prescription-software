/** Per-chamber: does this doctor rely on an assistant for intake? */
const KEY = "cos.doctor.chamberHasAssistant.v1";

export type ChamberAssistantMode = "yes" | "no" | "unset";

type Store = Record<string, boolean>;

function readStore(): Store {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "{}") as Store;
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
