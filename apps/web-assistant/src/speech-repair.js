/**
 * BD / clinical speech repairs shared with doctor panel intent.
 * Includes built-in name mishears (Murshid→Morshed) + teachable localStorage lexicon.
 */

const CUSTOM_NAME_KEY = "cos.voice.nameFixes.v1";

const EN_FIXES = [
  [/\bMurshid\b/gi, "Morshed"],
  [/\bMorshid\b/gi, "Morshed"],
  [/\bMurshed\b/gi, "Morshed"],
  [/\bMorsad\b/gi, "Morshed"],
  [/\bMorshad\b/gi, "Morshed"],
  [/\bMarshad\b/gi, "Morshed"],
  [/\bKareem\b/gi, "Karim"],
  [/\bKarem\b/gi, "Karim"],
  [/\bRehman\b/gi, "Rahman"],
  [/\bRahmaan\b/gi, "Rahman"],
  [/\bHussain\b/gi, "Hossain"],
  [/\bHussein\b/gi, "Hossain"],
  [/\bHossen\b/gi, "Hossain"],
  [/\bHosen\b/gi, "Hossain"],
  [/\bHosain\b/gi, "Hossain"],
  [/\bChoudhury\b/gi, "Chowdhury"],
  [/\bChaudhury\b/gi, "Chowdhury"],
  [/\bChaudhuri\b/gi, "Chowdhury"],
  [/\bChowdury\b/gi, "Chowdhury"],
  [/\bAhmad\b/gi, "Ahmed"],
  [/\bAhmod\b/gi, "Ahmed"],
  [/\bIslaam\b/gi, "Islam"],
  [/\bEslam\b/gi, "Islam"],
  [/\bAktar\b/gi, "Akter"],
  [/\bAkhtar\b/gi, "Akter"],
  [/\bBegom\b/gi, "Begum"],
  [/\bSultanaa\b/gi, "Sultana"],
  [/\bFatema\b/gi, "Fatima"],
  [/\bFathima\b/gi, "Fatima"],
  [/\bMohammad\b/gi, "Mohammad"],
  [/\bMuhammed\b/gi, "Muhammad"],
  [/\bMd\.?\b/gi, "Md"],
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

function titleCaseName(s) {
  return String(s || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => {
      if (/^md\.?$/i.test(w)) return "Md";
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    })
    .join(" ");
}

export function repairSpeechTranscript(transcript, opts = {}) {
  let t = String(transcript || "").trim();
  if (!t) return t;
  t = t.replace(/\b([A-Za-z]+)(?:\s+\1\b)+/gi, "$1");
  t = t.replace(/\s{2,}/g, " ").trim();
  // Taught spellings come from the engine's raw words and win over the built-in list.
  const taught = [];
  const protect = (text) => {
    for (const [heard, wanted] of loadCustomNameFixes()) {
      const esc = heard.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${esc}(?![\\p{L}\\p{M}\\p{N}])`, "giu");
      text = text.replace(re, () => `\uE000${taught.push(wanted) - 1}\uE001`);
    }
    return text;
  };
  t = protect(t);
  for (const [re, rep] of EN_FIXES) t = t.replace(re, rep);
  t = protect(t);
  t = t.replace(/\uE000(\d+)\uE001/g, (_, i) => taught[Number(i)]);
  if (opts.asName) t = titleCaseName(t);
  return t.trim();
}

/** Infer Whisper/sidecar mode from the focused control. */
export function dictateModeForControl(el) {
  if (!el) return "auto";
  const n = String(el.name || el.id || "").toLowerCase();
  if (n === "name" || n.endsWith(".name") || el.dataset.voiceMode === "name") return "name";
  if (n === "sex" || el.dataset.voiceMode === "sex") return "auto";
  return "clinical";
}
