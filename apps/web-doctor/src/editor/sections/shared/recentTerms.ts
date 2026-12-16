/**
 * Terms the doctor used lately, per section, on this computer. They come first
 * in the section's quick picks, so a doctor's usual words are one click away.
 */

const PREFIX = "cos.editor.recent.";
const MAX = 24;

export type Suggestion = {
  label: string;
  /** Bangla text, for bilingual sections such as Advice. */
  labelBn?: string;
  /** Small grey text in the list, such as an ICD-10 code. */
  hint?: string;
};

export function loadRecent(key: string): Suggestion[] {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    const list = raw ? (JSON.parse(raw) as Suggestion[]) : [];
    return Array.isArray(list) ? list.filter((s) => s && typeof s.label === "string" && s.label.trim()) : [];
  } catch {
    return [];
  }
}

export function rememberRecent(key: string, s: Suggestion): void {
  const label = s.label.trim();
  if (!label) return;
  const rest = loadRecent(key).filter((r) => r.label.toLowerCase() !== label.toLowerCase());
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify([{ ...s, label }, ...rest].slice(0, MAX)));
  } catch {
    // Storage full or blocked: quick picks still work without recents.
  }
}

/** Recents first, then the section's common list, without repeats. */
export function mergeSuggestions(recent: Suggestion[], common: Suggestion[]): Suggestion[] {
  const seen = new Set<string>();
  const out: Suggestion[] = [];
  for (const s of [...recent, ...common]) {
    const k = s.label.trim().toLowerCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(s);
  }
  return out;
}

/** Case-insensitive match on the label, Bangla text or hint; words may come in any order. */
export function matchSuggestions(list: Suggestion[], query: string, limit = 8): Suggestion[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list.slice(0, limit);
  const hay = (s: Suggestion) => `${s.label} ${s.labelBn ?? ""} ${s.hint ?? ""}`.toLowerCase();
  const scored = list
    .filter((s) => words.every((w) => hay(s).includes(w)))
    .map((s) => ({ s, starts: s.label.toLowerCase().startsWith(words[0]) ? 0 : 1 }));
  scored.sort((a, b) => a.starts - b.starts);
  return scored.slice(0, limit).map((x) => x.s);
}
