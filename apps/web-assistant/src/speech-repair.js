/**
 * BD / clinical speech repairs shared with doctor panel intent.
 * Includes built-in name mishears (Murshid→Morshed) + teachable localStorage lexicon.
 */

const CUSTOM_NAME_KEY = "cos.voice.nameFixes.v1";

const EN_FIXES = [
  [/\bMurshid\b/g, "Morshed"],
  [/\bMorshid\b/g, "Morshed"],
  [/\bMurshed\b/g, "Morshed"],
  [/\bMorsad\b/g, "Morshed"],
  [/\bKareem\b/g, "Karim"],
  [/\bRehman\b/g, "Rahman"],
  [/\bHussain\b/g, "Hossain"],
  [/\bHussein\b/g, "Hossain"],
  [/\bChoudhury\b/g, "Chowdhury"],
  [/\bChaudhury\b/g, "Chowdhury"],
  [/\bAhmad\b/g, "Ahmed"],
];

export function loadCustomNameFixes() {
  try {
    const raw = localStorage.getItem(CUSTOM_NAME_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (p) =>
          Array.isArray(p) &&
          typeof p[0] === "string" &&
          typeof p[1] === "string" &&
          p[0].trim().length >= 2 &&
          p[1].trim().length >= 1
      )
      .map(([a, b]) => [a.trim(), b.trim()]);
  } catch {
    return [];
  }
}

/** Teach: engine wrote `heard`, clinic wants `wanted` (shared key with doctor panel). */
export function teachNameFix(heard, wanted) {
  const a = String(heard || "").trim();
  const b = String(wanted || "").trim();
  if (!a || !b || a.toLowerCase() === b.toLowerCase()) return;
  const next = loadCustomNameFixes().filter(([h]) => h.toLowerCase() !== a.toLowerCase());
  next.unshift([a, b]);
  localStorage.setItem(CUSTOM_NAME_KEY, JSON.stringify(next.slice(0, 200)));
}

export function repairSpeechTranscript(transcript) {
  let t = String(transcript || "").trim();
  if (!t) return t;
  t = t.replace(/\b(\w+)(?:\s+\1\b)+/gi, "$1");
  t = t.replace(/\s{2,}/g, " ").trim();
  for (const [re, rep] of EN_FIXES) t = t.replace(re, rep);
  for (const [heard, wanted] of loadCustomNameFixes()) {
    const re = new RegExp(`\\b${heard.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi");
    t = t.replace(re, wanted);
  }
  return t.trim();
}
