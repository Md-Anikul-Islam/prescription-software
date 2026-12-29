/**
 * Spotlight ads (`org.controls.v1.spotlights[]`). A doctor sees at most one:
 * the live spotlight assigned to them. Doctors without one see none.
 */

export type Spotlight = {
  id: string;
  enabled: boolean;
  eyebrow: string;
  title: string;
  caption: string;
  linkUrl: string;
  /** Always "selected"; older readers still look at this field. */
  targetMode: "selected";
  doctorIds: string[];
};

/** As stored or sent: earlier versions allowed "all" doctors. */
type RawSpotlight = Partial<Omit<Spotlight, "targetMode">> & { id: string; targetMode?: string };

/** The single spotlight that existed before the list; its image stays where it was. */
export const LEGACY_SPOTLIGHT_ID = "legacy";
export const MAX_SPOTLIGHTS = 200;
export const DEFAULT_EYEBROW = "Partner product";

const ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Ids name folders on disk, so nothing but plain characters. */
export function isSpotlightId(id: unknown): id is string {
  return typeof id === "string" && ID_RE.test(id);
}

export function newSpotlightId(): string {
  return `spot_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Only web links open on both web and desktop. */
export function spotlightLink(v: unknown): string {
  const s = text(v, 500);
  return /^https?:\/\/[^\s/?#]+\S*$/i.test(s) ? s : "";
}

export function spotlightDoctorIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.map((id) => String(id).trim()).filter((id) => UUID_RE.test(id)))].slice(0, 500);
}

/** Any selected doctor list is kept; a spotlight for "all" doctors loses its audience and is turned off. */
export function asSpotlight(raw: RawSpotlight): Spotlight {
  const forAll = raw.targetMode === "all";
  return {
    id: raw.id,
    enabled: raw.enabled === true && !forAll,
    eyebrow: text(raw.eyebrow, 80),
    title: text(raw.title, 120),
    caption: text(raw.caption, 200),
    linkUrl: spotlightLink(raw.linkUrl),
    targetMode: "selected",
    doctorIds: forAll ? [] : spotlightDoctorIds(raw.doctorIds),
  };
}

/** Read from storage: nothing is live without a doctor. */
const stored = (raw: RawSpotlight): Spotlight => {
  const s = asSpotlight(raw);
  return s.doctorIds.length ? s : { ...s, enabled: false };
};

export type LegacySponsor = {
  sponsorEnabled: boolean;
  sponsorEyebrow: string;
  sponsorTitle: string;
  sponsorCaption: string;
  sponsorImageUrl: string;
  sponsorLinkUrl: string;
  sponsorTargetMode: "all" | "selected";
  sponsorDoctorIds: string[];
};

export function legacySpotlight(c: LegacySponsor): Spotlight {
  return stored({
    id: LEGACY_SPOTLIGHT_ID,
    enabled: c.sponsorEnabled,
    eyebrow: c.sponsorEyebrow,
    title: c.sponsorTitle,
    caption: c.sponsorCaption,
    linkUrl: c.sponsorLinkUrl,
    targetMode: c.sponsorTargetMode,
    doctorIds: c.sponsorDoctorIds,
  });
}

/** Stored list, or the old single spotlight carried over as the first entry. */
export function asSpotlights(raw: unknown, legacy: LegacySponsor, legacyHasImage: () => boolean): Spotlight[] {
  if (Array.isArray(raw)) {
    const seen = new Set<string>();
    const out: Spotlight[] = [];
    for (const row of raw.slice(0, MAX_SPOTLIGHTS)) {
      if (!row || typeof row !== "object" || !isSpotlightId(row.id) || seen.has(row.id)) continue;
      seen.add(row.id);
      out.push(stored(row));
    }
    return out;
  }
  const used =
    legacy.sponsorEnabled || legacy.sponsorTitle || legacy.sponsorCaption || legacy.sponsorLinkUrl || legacyHasImage();
  return used ? [legacySpotlight(legacy)] : [];
}

/** First live spotlight that already covers one of this one's doctors. */
export function spotlightConflict(list: Spotlight[], next: Spotlight): { other: Spotlight; doctorId: string } | null {
  if (!next.enabled) return null;
  for (const other of list) {
    if (other.id === next.id || !other.enabled) continue;
    const taken = new Set(other.doctorIds);
    const doctorId = next.doctorIds.find((id) => taken.has(id));
    if (doctorId) return { other, doctorId };
  }
  return null;
}

/** The spotlight assigned to this doctor, if any. */
export function pickSpotlight(
  list: Spotlight[],
  doctorId: string | null | undefined,
  hasImage: (id: string) => boolean
): Spotlight | null {
  if (!doctorId) return null;
  return list.find((s) => s.enabled && s.doctorIds.includes(doctorId) && hasImage(s.id)) ?? null;
}
