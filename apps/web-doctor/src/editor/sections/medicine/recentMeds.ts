/** Medicines this doctor picked lately on this computer, newest first: the Rx quick picks. */

export type RecentMed = { id?: string; brand: string; generic: string; strength: string; form: string };

const KEY = "cos.editor.recentMeds.v1";
const MAX = 40;

const keyOf = (m: RecentMed) => `${m.brand}|${m.strength}|${m.form}`.toLowerCase();

export function loadRecentMeds(): RecentMed[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || "[]") as RecentMed[];
    return Array.isArray(list) ? list.filter((m) => m && m.brand) : [];
  } catch {
    return [];
  }
}

export function rememberMed(m: RecentMed): void {
  try {
    const rest = loadRecentMeds().filter((x) => keyOf(x) !== keyOf(m));
    localStorage.setItem(KEY, JSON.stringify([m, ...rest].slice(0, MAX)));
  } catch {
    // Quick picks are a convenience; ignore storage errors.
  }
}
