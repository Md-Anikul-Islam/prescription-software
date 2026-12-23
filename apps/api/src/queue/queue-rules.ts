/** Queue rules without a database, so they can be tested on their own. */

export const VISIT_TYPES = ["new", "followup", "report"] as const;
export type VisitType = (typeof VISIT_TYPES)[number];

export type ChamberFees = { feeBdt: number | null; feeFollowupBdt?: number | null; feeReportBdt?: number | null };

/**
 * The chamber's visit fee for a visit type. A follow-up or report fee left
 * empty costs the same as a new visit. Undefined when no fee is set at all.
 */
export function feeFor(chamber: ChamberFees, type?: string | null): number | undefined {
  const own = type === "followup" ? chamber.feeFollowupBdt : type === "report" ? chamber.feeReportBdt : null;
  const fee = own ?? chamber.feeBdt;
  return fee != null && fee >= 0 ? fee : undefined;
}

/** Queue order: staff's own order first, then serial. */
export const QUEUE_ORDER = [{ position: "asc" as const }, { serial: "asc" as const }];

/**
 * The waiting ids after moving one next to another. Without a neighbour (an
 * empty lane) the order stays. Null when a named neighbour is no longer waiting.
 */
export function movedOrder(
  ids: string[],
  id: string,
  to: { beforeId?: string | null; afterId?: string | null }
): string[] | null {
  const anchor = to.beforeId || to.afterId;
  if (!anchor || anchor === id) return ids;
  const rest = ids.filter((x) => x !== id);
  const at = rest.indexOf(anchor);
  if (at < 0) return null;
  rest.splice(to.beforeId ? at : at + 1, 0, id);
  return rest;
}

export type NameMode = "full" | "short" | "none";

const firstLetter = (word: string) => {
  const seg = new Intl.Segmenter("bn", { granularity: "grapheme" }).segment(word)[Symbol.iterator]().next();
  return seg.done ? "" : seg.value.segment;
};

/** A name for the public screen: full, "Rahima B." or nothing. */
export function publicName(name: string | null | undefined, mode: NameMode): string {
  const words = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (mode === "none" || !words.length) return "";
  if (mode === "full" || words.length === 1) return words.join(" ");
  return `${words.slice(0, -1).join(" ")} ${firstLetter(words[words.length - 1])}.`;
}

export type QueueSlide = {
  id: string;
  image: string;
  title: string;
  text: string;
  /** cover = fill the space (edges may be cut), contain = show the whole image. */
  fit: "cover" | "contain";
  on: boolean;
};

export type QueueSetupConfig = {
  lang: "en" | "bn" | "both";
  names: NameMode;
  heading: string;
  notice: string;
  nextCount: number;
  slideSeconds: number;
  slides: QueueSlide[];
  voice: {
    on: boolean;
    where: "doctor" | "screen" | "both";
    chime: boolean;
    repeat: number;
    rate: number;
    textEn: string;
    textBn: string;
    /** Also ask the patient after this one to be ready. */
    next: boolean;
    nextEn: string;
    nextBn: string;
  };
  /** Call the next patient as soon as a visit is finished (a prescription is saved). */
  autoCall: boolean;
};

export const DEFAULT_SETUP: QueueSetupConfig = {
  lang: "both",
  names: "full",
  heading: "",
  notice: "",
  nextCount: 4,
  slideSeconds: 10,
  slides: [],
  voice: {
    on: true,
    where: "doctor",
    chime: true,
    repeat: 1,
    rate: 0.9,
    textEn: "Serial number {serial}, {name}, please come to the doctor's room.",
    textBn: "সিরিয়াল নম্বর {serial}, {name}, অনুগ্রহ করে ডাক্তারের রুমে আসুন।",
    next: false,
    nextEn: "Next, serial number {serial}, {name}, please be ready.",
    nextBn: "এরপর সিরিয়াল নম্বর {serial}, {name}, প্রস্তুত থাকুন।",
  },
  autoCall: false,
};

export const MAX_SLIDES = 12;
/** Images are kept inline as data URLs; the request body limit is 4 MB. */
export const MAX_SETUP_CHARS = 3_500_000;

const IMAGE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const str = (v: unknown, max: number, fallback = "") => (typeof v === "string" ? v.trim().slice(0, max) : fallback);
const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
const num = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
const pick = <T extends string>(v: unknown, of: readonly T[], fallback: T) =>
  (of as readonly unknown[]).includes(v) ? (v as T) : fallback;

/** Anything stored or sent, as a complete and safe setup. Unknown fields are dropped. */
export function normalizeSetup(raw: unknown): QueueSetupConfig {
  const r = obj(raw);
  const v = obj(r.voice);
  const d = DEFAULT_SETUP;
  const slides = (Array.isArray(r.slides) ? r.slides : []).slice(0, MAX_SLIDES).map((x, i): QueueSlide => {
    const s = obj(x);
    const image = typeof s.image === "string" && IMAGE.test(s.image) ? s.image : "";
    return {
      id: str(s.id, 40) || `s${i + 1}`,
      image,
      title: str(s.title, 120),
      text: str(s.text, 400),
      fit: pick(s.fit, ["cover", "contain"] as const, "cover"),
      on: bool(s.on, true),
    };
  });
  return {
    lang: pick(r.lang, ["en", "bn", "both"] as const, d.lang),
    names: pick(r.names, ["full", "short", "none"] as const, d.names),
    heading: str(r.heading, 80),
    notice: str(r.notice, 200),
    nextCount: Math.round(num(r.nextCount, 1, 6, d.nextCount)),
    slideSeconds: Math.round(num(r.slideSeconds, 3, 120, d.slideSeconds)),
    slides,
    voice: {
      on: bool(v.on, d.voice.on),
      where: pick(v.where, ["doctor", "screen", "both"] as const, d.voice.where),
      chime: bool(v.chime, d.voice.chime),
      repeat: Math.round(num(v.repeat, 1, 3, d.voice.repeat)),
      rate: num(v.rate, 0.6, 1.3, d.voice.rate),
      textEn: str(v.textEn, 200) || d.voice.textEn,
      textBn: str(v.textBn, 200) || d.voice.textBn,
      next: bool(v.next, d.voice.next),
      nextEn: str(v.nextEn, 200) || d.voice.nextEn,
      nextBn: str(v.nextBn, 200) || d.voice.nextBn,
    },
    autoCall: bool(r.autoCall, d.autoCall),
  };
}
