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

/** Waiting-room screen layouts: doctor card beside the queue, queue beside slides, or the queue alone. */
export const SCREEN_LAYOUTS = ["doctor-left", "doctor-right", "slides", "queue"] as const;
export type ScreenLayout = (typeof SCREEN_LAYOUTS)[number];

/** Screen colours: the queue panel, its highlight, the page and the page's text. */
export type ScreenTheme = { panel: string; accent: string; bg: string; ink: string };

export type ScreenDoctor = { photo: string; name: string; degrees: string; specialty: string; info: string };

export type QueueSetupConfig = {
  layout: ScreenLayout;
  /** Top left of the screen; empty hides it. */
  brand: string;
  /** Top right: a sponsor's logo and a short line. */
  sponsor: { logo: string; text: string };
  /** The doctor card. Empty name = filled from the doctor's profile on the screen. */
  doctor: ScreenDoctor;
  theme: ScreenTheme;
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

export const DEFAULT_THEME: ScreenTheme = { panel: "#0d3f34", accent: "#1d8a6e", bg: "#ffffff", ink: "#15241f" };

export const DEFAULT_SETUP: QueueSetupConfig = {
  layout: "doctor-left",
  brand: "Clinical OS",
  sponsor: { logo: "", text: "" },
  doctor: { photo: "", name: "", degrees: "", specialty: "", info: "" },
  theme: DEFAULT_THEME,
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

/** An announcement that pauses visits: until a time, or until the doctor resumes (null). */
export type QueuePauseState = { text: string; textBn: string; startedAt: Date; until: Date | null; speak: boolean };

/** Whether a pause still holds. */
export const pauseActive = (p: { until: Date | null } | null | undefined, now = new Date()): boolean => !!p && (p.until === null || p.until > now);
/** Images are kept inline as data URLs; the request body limit is 4 MB. */
export const MAX_SETUP_CHARS = 3_500_000;

const IMAGE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;
const HTTPS_IMAGE = /^https:\/\/[^\s"'<>]{1,500}$/;
const HEX = /^#[0-9a-f]{6}$/i;
const image = (v: unknown, https = false) =>
  typeof v === "string" && (IMAGE.test(v) || (https && HTTPS_IMAGE.test(v))) ? v : "";
const color = (v: unknown, fallback: string) => (typeof v === "string" && HEX.test(v) ? v.toLowerCase() : fallback);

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
    return {
      id: str(s.id, 40) || `s${i + 1}`,
      image: image(s.image),
      title: str(s.title, 120),
      text: str(s.text, 400),
      fit: pick(s.fit, ["cover", "contain"] as const, "cover"),
      on: bool(s.on, true),
    };
  });
  const sponsor = obj(r.sponsor);
  const doc = obj(r.doctor);
  const theme = obj(r.theme);
  return {
    // Setups saved before layouts existed keep their slides.
    layout: pick(r.layout, SCREEN_LAYOUTS, slides.length ? "slides" : d.layout),
    brand: typeof r.brand === "string" ? str(r.brand, 40) : d.brand,
    sponsor: { logo: image(sponsor.logo), text: str(sponsor.text, 80) },
    doctor: {
      photo: image(doc.photo, true),
      name: str(doc.name, 80),
      degrees: str(doc.degrees, 160),
      specialty: str(doc.specialty, 120),
      info: str(doc.info, 400),
    },
    theme: {
      panel: color(theme.panel, d.theme.panel),
      accent: color(theme.accent, d.theme.accent),
      bg: color(theme.bg, d.theme.bg),
      ink: color(theme.ink, d.theme.ink),
    },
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
