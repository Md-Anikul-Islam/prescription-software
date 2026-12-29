/** Shared headset / mic dictation helpers for doctor panel fields. */

export type DictationMode = "text" | "number" | "sex";

export type SpeechAlternative = { transcript: string; confidence?: number };

export type SpeechRec = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort?: () => void;
  onresult:
    | ((ev: {
        resultIndex: number;
        results: ArrayLike<{
          isFinal: boolean;
          length: number;
          [i: number]: SpeechAlternative;
        }>;
      }) => void)
    | null;
  onerror: ((ev?: { error?: string }) => void) | null;
  onend: (() => void) | null;
  onnomatch?: (() => void) | null;
};

/** Reject guesses below this confidence when the engine reports confidence. */
export const MIN_SPEECH_CONFIDENCE = 0.52;

export function getSpeechRecognition(): (new () => SpeechRec) | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRec;
    webkitSpeechRecognition?: new () => SpeechRec;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

/** Clinical lexicon used to prefer the right alternative when pronunciation is ambiguous. */
const CLINICAL_LEXICON =
  /\b(metformin|amoxicillin|paracetamol|acetaminophen|ibuprofen|diclofenac|omeprazole|azithromycin|ciprofloxacin|levofloxacin|amlodipine|losartan|atorvastatin|rosuvastatin|montelukast|salbutamol|prednisolone|dexamethasone|cetirizine|fexofenadine|fexo|faxo|pantoprazole|esomeprazole|clopidogrel|aspirin|warfarin|insulin|glimepiride|sitagliptin|dapagliflozin|empagliflozin|penicillin|cephalexin|cefuroxime|ceftriaxone|metronidazole|fluconazole|napa|seclo|cyclo|losec|amodis|maxpro|hypertension|diabetes|asthma|copd|ckd|uti|urti|fever|cough|headache|nausea|vomiting|diarrhea|diarrhoea|pregnancy|creatinine|egfr|hba1c)\b/i;

function clinicalBonus(transcript: string): number {
  let bonus = 0;
  const t = transcript.toLowerCase();
  if (CLINICAL_LEXICON.test(t)) bonus += 0.12;
  // Prefer repaired/common spellings over obvious mishears
  if (/\b(metaformin|metforman|amoxycilin|amoxicilin|omeprazol|ibuprofin|diclofenack)\b/i.test(t)) {
    bonus -= 0.08;
  }
  // Short noise fragments
  if (t.length < 2) bonus -= 0.3;
  return bonus;
}

/** Pick the strongest alternative from a speech result row (confidence + clinical fit). */
export function pickBestAlternative(
  row: ArrayLike<SpeechAlternative> & { length: number }
): { transcript: string; confidence: number } | null {
  let best: { transcript: string; confidence: number; score: number } | null = null;
  for (let i = 0; i < row.length; i++) {
    const alt = row[i];
    const transcript = String(alt?.transcript || "").trim();
    if (!transcript) continue;
    const confidence =
      typeof alt.confidence === "number" && Number.isFinite(alt.confidence) && alt.confidence > 0
        ? alt.confidence
        : 0.72; // Chromium often omits confidence — treat as usable mid-high
    const score = confidence + clinicalBonus(transcript) - i * 0.01; // slight preference for earlier alts if tied
    if (!best || score > best.score) {
      best = { transcript, confidence, score };
    }
  }
  return best ? { transcript: best.transcript, confidence: best.confidence } : null;
}

/**
 * Clinical / BD pronunciation repairs for common mic mishears.
 * Applied after the engine picks a transcript — does not invent drugs.
 */
const EN_FIXES: Array<[RegExp, string]> = [
  // Brand / generic mishears (BD chamber)
  // Seclo — engines often hear "cyclo" / "sicklo" for BD pronunciation
  [
    /\b(?:cyclo|sicklo|seeklo|siclo|seklo|ceklo|sucklo|siklo|syclo|see\s*clo|sea\s*clo|c\s*clo|cycloo?|seclo)\b/gi,
    "Seclo",
  ],
  // Fexo — Whisper often writes faxo / fekso / pexo
  [
    /\b(?:fexo|faxo|fekso|fexxo|fexso|fexco|pexo|phexo|fex\s*o|fax\s*o|fex\s*oh|f\s*exo)\b/gi,
    "Fexo",
  ],
  [/\bf[ae]xofenadin(?:e)?\b/gi, "Fexofenadine"],
  [/\b(?:napa|napper|napha|knapper|nepa|nappa|napaa)\b/gi, "Napa"],
  [/\b(?:amodis|a\s*modest|amodas|amodes|amodous|amodees)\b/gi, "Amodis"],
  [/\b(?:losec|lowsec|lossek)\b/gi, "Losec"],
  [/\b(?:maxpro|max\s*pro|maxproh)\b/gi, "Maxpro"],
  [/\b(?:pantonix|pantonic|pantonyx|pantonixx)\b/gi, "Pantonix"],
  [/\b(?:sergel|sergil|surgel|sergale)\b/gi, "Sergel"],
  [/\b(?:neoceptin|neo\s*ceptin|neoseptin)\b/gi, "Neoceptin"],
  [/\b(?:filmet|filmate|film\s*et)\b/gi, "Filmet"],
  [/\b(?:ciprocin|ciprocin|siprocin)\b/gi, "Ciprocin"],
  [/\b(?:azithrocin|azithrocyn|azithro\s*cin)\b/gi, "Azithrocin"],
  [/\bmontair\b/gi, "Montair"],
  [/\bmonas\b/gi, "Monas"],
  [/\bmetaformin\b/gi, "Metformin"],
  [/\bmetforman\b/gi, "Metformin"],
  [/\bmet\s*formin\b/gi, "Metformin"],
  [/\bamox[iy]cill?in\b/gi, "Amoxicillin"],
  [/\bamoxycillin\b/gi, "Amoxicillin"],
  [/\bamoxil\b/gi, "Amoxil"],
  [/\bom[ei]prazol(?:e)?\b/gi, "Omeprazole"],
  [/\bpant[oa]prazol(?:e)?\b/gi, "Pantoprazole"],
  [/\besom[ei]prazol(?:e)?\b/gi, "Esomeprazole"],
  [/\bibuprofin\b/gi, "Ibuprofen"],
  [/\bibuprofen\b/gi, "Ibuprofen"],
  [/\bdiclofenack?\b/gi, "Diclofenac"],
  [/\bazithro(?:mycin)?\b/gi, "Azithromycin"],
  [/\bcipro(?:floxacin)?\b/gi, "Ciprofloxacin"],
  [/\blevofloxacin\b/gi, "Levofloxacin"],
  [/\bamlodipin(?:e)?\b/gi, "Amlodipine"],
  [/\blosartan\b/gi, "Losartan"],
  [/\batorvastatin\b/gi, "Atorvastatin"],
  [/\brosuvastatin\b/gi, "Rosuvastatin"],
  [/\bmont[ei]lukast\b/gi, "Montelukast"],
  [/\bsalbutam[oa]l\b/gi, "Salbutamol"],
  [/\bprednis[oa]lone\b/gi, "Prednisolone"],
  [/\bdexamethas[oa]ne\b/gi, "Dexamethasone"],
  [/\bcetirizine\b/gi, "Cetirizine"],
  [/\bpenicil+in\b/gi, "Penicillin"],
  [/\bmetronidazol(?:e)?\b/gi, "Metronidazole"],
  [/\bfluconazol(?:e)?\b/gi, "Fluconazole"],
  [/\bclopidogrel\b/gi, "Clopidogrel"],
  [/\bwarfarin\b/gi, "Warfarin"],
  [/\bglimepiride\b/gi, "Glimepiride"],
  [/\bsitagliptin\b/gi, "Sitagliptin"],
  // Clinical phrases
  [/\bpain\s*killer\b/gi, "analgesic"],
  [/\bblood\s*pressure\b/gi, "blood pressure"],
  [/\bhigh\s*b\.?\s*p\.?\b/gi, "hypertension"],
  [/\blow\s*b\.?\s*p\.?\b/gi, "hypotension"],
  [/\bdiabetes\b/gi, "diabetes"],
  [/\bdiabetic\b/gi, "diabetic"],
  [/\bhypertension\b/gi, "hypertension"],
  [/\bhypertensive\b/gi, "hypertensive"],
  [/\basthma\b/gi, "asthma"],
  [/\burti\b/gi, "URTI"],
  [/\buri\b/gi, "URI"],
  [/\buti\b/gi, "UTI"],
  [/\bc\.?\s*o\.?\s*p\.?\s*d\.?\b/gi, "COPD"],
  [/\bckd\b/gi, "CKD"],
  [/\bhba1c\b/gi, "HbA1c"],
  [/\bhba\s*1\s*c\b/gi, "HbA1c"],
  [/\bh\.?\s*b\.?\s*a\.?\s*1\.?\s*c\b/gi, "HbA1c"],
  [/\bcreatinine\b/gi, "creatinine"],
  [/\be\.?\s*g\.?\s*f\.?\s*r\.?\b/gi, "eGFR"],
  [/\begfr\b/gi, "eGFR"],
  [/\bfever\b/gi, "fever"],
  [/\bcough\b/gi, "cough"],
  [/\bhead\s*ache\b/gi, "headache"],
  [/\bsore\s*throat\b/gi, "sore throat"],
  [/\brunny\s*nose\b/gi, "runny nose"],
  [/\bbody\s*ache\b/gi, "body ache"],
  [/\bchest\s*pain\b/gi, "chest pain"],
  [/\babdominal\s*pain\b/gi, "abdominal pain"],
  [/\bshort(?:ness)?\s*of\s*breath\b/gi, "shortness of breath"],
  // Dosing / advice spoken fragments
  [/\btwice\s*(a|per)?\s*day\b/gi, "twice daily"],
  [/\bthrice\s*(a|per)?\s*day\b/gi, "three times daily"],
  [/\bonce\s*(a|per)?\s*day\b/gi, "once daily"],
  [/\bafter\s*meal(?:s)?\b/gi, "after meals"],
  [/\bbefore\s*meal(?:s)?\b/gi, "before meals"],
  [/\bwith\s*food\b/gi, "with food"],
  // Common BD name mishears (Google STT → local spelling)
  [/\bMurshid\b/g, "Morshed"],
  [/\bMorshid\b/g, "Morshed"],
  [/\bMurshed\b/g, "Morshed"],
  [/\bMorsad\b/g, "Morshed"],
  [/\bKarim\b/g, "Karim"],
  [/\bKareem\b/g, "Karim"],
  [/\bRahman\b/g, "Rahman"],
  [/\bRehman\b/g, "Rahman"],
  [/\bHossain\b/g, "Hossain"],
  [/\bHussain\b/g, "Hossain"],
  [/\bHussein\b/g, "Hossain"],
  [/\bChowdhury\b/g, "Chowdhury"],
  [/\bChoudhury\b/g, "Chowdhury"],
  [/\bChaudhury\b/g, "Chowdhury"],
  [/\bAhmed\b/g, "Ahmed"],
  [/\bAhmad\b/g, "Ahmed"],
];

const CUSTOM_NAME_KEY = "cos.voice.nameFixes.v1";

/** Clinic-taught speech → spelling pairs (persisted in localStorage). */
export function loadCustomNameFixes(): Array<[string, string]> {
  try {
    const raw = localStorage.getItem(CUSTOM_NAME_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (p): p is [string, string] =>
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

/** Teach the mic: when engine writes `heard`, prefer `wanted` next time (all panels using this helper). */
export function teachNameFix(heard: string, wanted: string): void {
  const a = String(heard || "").trim();
  const b = String(wanted || "").trim();
  if (!a || !b || a.toLowerCase() === b.toLowerCase()) return;
  const next = loadCustomNameFixes().filter(([h]) => h.toLowerCase() !== a.toLowerCase());
  next.unshift([a, b]);
  localStorage.setItem(CUSTOM_NAME_KEY, JSON.stringify(next.slice(0, 200)));
}

function applyCustomNameFixes(text: string): string {
  let t = text;
  for (const [heard, wanted] of loadCustomNameFixes()) {
    const esc = heard.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${esc}(?![\\p{L}\\p{M}\\p{N}])`, "giu");
    t = t.replace(re, () => wanted);
  }
  return t;
}

const BN_FIXES: Array<[RegExp, string]> = [
  [/জ্বর/g, "জ্বর"],
  [/কাশ[িী]/g, "কাশি"],
  [/মাথাব্যাথা|মাথা ব্যাথা|মাথাব্যতা/g, "মাথাব্যথা"],
  [/পেটব্যাথা|পেট ব্যাথা|পেটব্যতা/g, "পেটব্যথা"],
  [/ডায়াবেটিস|ডায়বেটিস|ডায়াবেটিক/g, "ডায়াবেটিস"],
  [/উচ্চ রক্তচাপ|হাই প্রেসার|হাইপ্রেসার/g, "উচ্চ রক্তচাপ"],
  [/খাবারের পরে|খাবার পরে/g, "খাবারের পরে"],
  [/খাবারের আগে|খাবার আগে/g, "খাবারের আগে"],
  [/দিনে দুইবার|দিনে দুবার/g, "দিনে দুইবার"],
  [/দিনে তিনবার/g, "দিনে তিনবার"],
  [/পর্যাপ্ত পানি|অনেক পানি/g, "পর্যাপ্ত পানি"],
  [/বিশ্রাম নিন|বিশ্রাম করুন/g, "বিশ্রাম নিন"],
];

/** True when transcript contains Bengali script. */
export function transcriptHasBengali(transcript: string): boolean {
  return /[\u0980-\u09FF]/.test(String(transcript || ""));
}

export function repairClinicalTranscript(
  transcript: string,
  _lang?: string
): string {
  let t = transcript.trim();
  if (!t) return t;
  // Collapse stutter / duplicate words from interim merges: "pain pain" → "pain"
  t = t.replace(/\b([A-Za-z]+)(?:\s+\1\b)+/gi, "$1");
  // Bangla-ish duplicate tokens (spaced)
  t = t.replace(/([\u0980-\u09E5]+)(?:\s+\1)+/g, "$1");
  // Whisper syllable loops without spaces: নেনেনেনে… → নেনে (digits such as 1000 stay intact)
  t = t.replace(/([^\d\u09E6-\u09EF])\1{2,}/gu, "$1$1");
  for (const n of [4, 3, 2]) {
    const re = new RegExp(`([^\\d\\u09E6-\\u09EF]{${n}})\\1{2,}`, "gu");
    t = t.replace(re, "$1");
  }
  t = t.replace(/\s{2,}/g, " ").trim();
  // Apply both EN + BN repairs — Mic accepts either language without a toggle.
  for (const [re, rep] of EN_FIXES) t = t.replace(re, rep);
  for (const [re, rep] of BN_FIXES) t = t.replace(re, rep);
  t = applyCustomNameFixes(t);
  return t.trim();
}

export function normalizeSexTranscript(transcript: string): "male" | "female" | "others" | null {
  const t = transcript.toLowerCase().trim();
  if (/\b(female|woman|girl|mehela)\b/.test(t) || /মহিলা|নারী|মেয়ে|মেয়ে/.test(t) || /^f$/.test(t)) return "female";
  if (
    (/\b(male|man|boy|purush)\b/.test(t) || /পুরুষ|ছেলে/.test(t) || /^m$/.test(t)) &&
    !/\bfemale\b/.test(t)
  ) {
    return "male";
  }
  if (/\b(other|others|non[-\s]?binary|unspecified)\b/.test(t)) return "others";
  return null;
}

const NUMBER_WORDS: Record<string, string> = {
  zero: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  ten: "10",
  eleven: "11",
  twelve: "12",
  fifteen: "15",
  twenty: "20",
  thirty: "30",
  forty: "40",
  fifty: "50",
  sixty: "60",
  seventy: "70",
  eighty: "80",
  ninety: "90",
  hundred: "100",
};

export function extractSpokenNumber(transcript: string): string | null {
  // Chrome bn-BD may return Bangla digits — normalize before parse.
  const raw = String(transcript)
    .replace(/[০-৯]/g, (ch) => String("০১২৩৪৫৬৭৮৯".indexOf(ch)))
    .replace(/,/g, "")
    .trim();
  const m = raw.match(/\d+(?:\.\d+)?/);
  if (m) return m[0];
  const lower = raw.toLowerCase();
  // "one two five" → 125 for BP-style
  const parts = lower.split(/\s+/).map((w) => NUMBER_WORDS[w]).filter(Boolean);
  if (parts.length >= 2 && parts.every((p) => p.length === 1)) {
    return parts.join("");
  }
  const word = lower.split(/\s+/)[0];
  if (word && NUMBER_WORDS[word]) return NUMBER_WORDS[word];
  return null;
}

export function formatDictationValue(
  transcript: string,
  mode: DictationMode,
  previous = ""
): string | null {
  const raw = transcript.trim();
  if (!raw) return null;
  if (mode === "sex") return normalizeSexTranscript(raw);
  if (mode === "number") return extractSpokenNumber(raw);
  return previous.trim() ? `${previous.trim()} ${raw}` : raw;
}

/**
 * Merge a newly finalized utterance into the field value.
 * Avoids double-append when the same phrase is repeated by the engine.
 */
export function mergeDictationChunk(previous: string, chunk: string): string {
  const prev = previous.trim();
  const next = chunk.trim();
  if (!next) return prev;
  if (!prev) return next;
  if (prev.endsWith(next)) return prev;
  if (next.startsWith(prev) && next.length > prev.length) return next;
  // Overlap merge: "... fever cough" + "cough headache" → "... fever cough headache"
  const prevWords = prev.split(/\s+/);
  const nextWords = next.split(/\s+/);
  for (let k = Math.min(prevWords.length, nextWords.length); k > 0; k--) {
    if (prevWords.slice(-k).join(" ").toLowerCase() === nextWords.slice(0, k).join(" ").toLowerCase()) {
      return [...prevWords, ...nextWords.slice(k)].join(" ");
    }
  }
  return `${prev} ${next}`;
}
