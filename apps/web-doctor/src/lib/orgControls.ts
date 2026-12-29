import { apiBase, authFetch, getSession } from "../api/client";
import { asBlockRules, type BlockRule } from "../catalog/blockRules";
import type { Bind } from "../catalog/medicineOrder";

export type OrgSponsor = {
  enabled: boolean;
  eyebrow: string;
  title: string;
  caption: string;
  imageUrl: string;
  linkUrl: string;
};

export type OrgPublic = {
  brand: { color: string; soft: string; hover: string };
  features: {
    helper: boolean;
    helperDiagnose: boolean;
    library: boolean;
    dictation: boolean;
    anatomy3d: boolean;
    medicineSearch: boolean;
    prescriptionSign: boolean;
    patientRegister: boolean;
    queue: boolean;
    share: boolean;
    print: boolean;
    syncPush: boolean;
    appointments: boolean;
    printProfiles: boolean;
    assistants: boolean;
    chambers: boolean;
    doctorItems: boolean;
    eyeGlass: boolean;
    dentalChart: boolean;
    dietChart: boolean;
    physiotherapy: boolean;
    whatsapp: boolean;
    queueScreen: boolean;
    visitFees: boolean;
    assistantPresence: boolean;
    dayClose: boolean;
  };
  /** Free plan: screens stay visible, clinical actions stay locked. */
  tourMode: boolean;
  maintenanceMode: boolean;
  bannerMessage: string;
  maxRxLines: number;
  sponsor: OrgSponsor;
  searchBlocklist: string[];
  blockRules: BlockRule[];
  /** Brand names of the catalogue medicines those rules block. */
  blockedBrands: string[];
  /** This doctor's pharma-bound products, for offline search. */
  pharmaBinds: Bind[];
};

const DEFAULT_SPONSOR: OrgSponsor = {
  enabled: false,
  eyebrow: "Partner product",
  title: "",
  caption: "",
  imageUrl: "",
  linkUrl: "",
};

const DEFAULTS: OrgPublic = {
  brand: { color: "#0b5f4b", soft: "#e4f3ee", hover: "#147a61" },
  features: {
    helper: true,
    helperDiagnose: true,
    library: true,
    dictation: true,
    anatomy3d: true,
    medicineSearch: true,
    prescriptionSign: true,
    patientRegister: true,
    queue: true,
    share: true,
    print: true,
    syncPush: true,
    appointments: true,
    printProfiles: true,
    assistants: true,
    chambers: true,
    doctorItems: true,
    eyeGlass: true,
    dentalChart: true,
    dietChart: true,
    physiotherapy: true,
    whatsapp: true,
    queueScreen: true,
    visitFees: true,
    assistantPresence: true,
    dayClose: true,
  },
  tourMode: false,
  maintenanceMode: false,
  bannerMessage: "",
  maxRxLines: 20,
  sponsor: DEFAULT_SPONSOR,
  searchBlocklist: [],
  blockRules: [],
  blockedBrands: [],
  pharmaBinds: [],
};

/** The last binds from the server, kept per doctor so they still rank after an offline start. */
const bindsKey = () => {
  const id = getSession()?.doctor?.id;
  return id ? `cos.doctor.pharmaBinds.${id}` : "";
};

function keepBinds(raw: unknown): Bind[] {
  const list = (Array.isArray(raw) ? raw : []).map((b) => ({ brand: String(b?.brand ?? ""), generic: String(b?.generic ?? ""), company: String(b?.company ?? "") }));
  try {
    if (bindsKey()) localStorage.setItem(bindsKey(), JSON.stringify(list));
  } catch {
    /* storage full: kept in memory */
  }
  return list;
}

function storedBinds(): Bind[] {
  try {
    const list = JSON.parse((bindsKey() && localStorage.getItem(bindsKey())) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** The last Rx limits from the server, so they hold after an offline start. */
const LIMITS_KEY = "cos.doctor.rxLimits";
type Limits = Pick<OrgPublic, "maxRxLines" | "searchBlocklist" | "blockRules" | "blockedBrands">;

function asLimits(b: Partial<OrgPublic> & { searchBlockRules?: unknown }): Limits {
  const blockRules = asBlockRules(b.searchBlockRules ?? b.blockRules, b.searchBlocklist);
  return {
    maxRxLines: typeof b.maxRxLines === "number" && b.maxRxLines >= 1 ? Math.min(40, Math.floor(b.maxRxLines)) : DEFAULTS.maxRxLines,
    searchBlocklist: blockRules.map((r) => r.value),
    blockRules,
    blockedBrands: Array.isArray(b.blockedBrands) ? b.blockedBrands.filter((x) => typeof x === "string") : [],
  };
}

function keepLimits(limits: Limits, signedIn: boolean): Limits {
  if (!signedIn && limits.blockRules.length) {
    // The server lists blocked brands only for signed-in doctors.
    const kept = storedLimits();
    if (JSON.stringify(kept.blockRules) === JSON.stringify(limits.blockRules)) limits = { ...limits, blockedBrands: kept.blockedBrands };
  }
  try {
    localStorage.setItem(LIMITS_KEY, JSON.stringify(limits));
  } catch {
    /* storage full: kept in memory */
  }
  return limits;
}

function storedLimits(): Limits {
  try {
    return asLimits(JSON.parse(localStorage.getItem(LIMITS_KEY) || "{}") ?? {});
  } catch {
    return asLimits({});
  }
}

/** Before the server answers, or without it. */
let offline: OrgPublic | null = null;
const offlineControls = (): OrgPublic => ({ ...DEFAULTS, ...storedLimits(), pharmaBinds: storedBinds() });

let cached: OrgPublic | null = null;
let orgPublicVersion = 0;
let requestSequence = 0;
let appliedSequence = 0;
let cacheGeneration = 0;
/** Whose spotlight is in the cache: "" when it was loaded signed out. */
let cachedFor = "";
const currentDoctor = () => getSession()?.doctor?.id || "";
const listeners = new Set<() => void>();

export function getOrgPublicCached(): OrgPublic {
  return cached || (offline ??= offlineControls());
}

export function getOrgPublicVersion(): number {
  return orgPublicVersion;
}

/** Re-render doctor panels when Super Admin flips spotlight / locks / banner. */
export function subscribeOrgPublic(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notifyOrgPublic() {
  orgPublicVersion += 1;
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      /* ignore subscriber errors */
    }
  });
}

export function applyOrgBrand(brand: OrgPublic["brand"]) {
  const root = document.documentElement;
  root.style.setProperty("--brand", brand.color);
  root.style.setProperty("--brand-2", brand.hover);
  root.style.setProperty("--brand-soft", brand.soft);
}

/** Drop in-memory org cache (call on logout / doctor switch). */
export function clearOrgPublicCache() {
  cached = null;
  offline = null;
  cacheGeneration += 1;
  appliedSequence = requestSequence;
  notifyOrgPublic();
}

function asSponsor(raw: unknown): OrgSponsor {
  const s = (raw && typeof raw === "object" ? raw : {}) as Partial<OrgSponsor> & { targetMode?: string };
  return {
    // Only a spotlight assigned to this doctor: older servers also sent one for everybody.
    enabled: s.enabled === true && s.targetMode === "selected",
    eyebrow: typeof s.eyebrow === "string" && s.eyebrow.trim() ? s.eyebrow.trim() : DEFAULT_SPONSOR.eyebrow,
    title: typeof s.title === "string" ? s.title.trim() : "",
    caption: typeof s.caption === "string" ? s.caption.trim() : "",
    imageUrl: typeof s.imageUrl === "string" ? s.imageUrl.trim() : "",
    linkUrl: typeof s.linkUrl === "string" ? s.linkUrl.trim() : "",
  };
}

function resolveOrgApiBases(): string[] {
  const bases: string[] = [];
  const primary = apiBase();
  if (primary) bases.push(primary.replace(/\/$/, ""));
  // Desktop file:// / inject race: always try Nest directly as fallback.
  if (!bases.includes("http://127.0.0.1:3001")) bases.push("http://127.0.0.1:3001");
  if (!bases.includes("http://localhost:3001")) bases.push("http://localhost:3001"); // legacy alias
  if (!bases.includes("http://127.0.0.1:3101")) bases.push("http://127.0.0.1:3101");
  return bases;
}

function sponsorSignature(s: OrgSponsor): string {
  return [s.enabled ? "1" : "0", s.imageUrl, s.title, s.caption, s.eyebrow, s.linkUrl].join("|");
}

function orgSignature(o: OrgPublic): string {
  return [
    sponsorSignature(o.sponsor),
    o.maintenanceMode ? "1" : "0",
    o.bannerMessage,
    o.maxRxLines,
    o.tourMode ? "1" : "0",
    JSON.stringify(o.features),
    o.brand.color,
    o.brand.soft,
    o.brand.hover,
    JSON.stringify(o.pharmaBinds),
    JSON.stringify(o.blockRules),
    o.blockedBrands.length,
  ].join("::");
}

export async function loadOrgPublic(): Promise<OrgPublic> {
  const bases = resolveOrgApiBases();
  let lastErr: unknown;
  const sequence = ++requestSequence;
  const generation = cacheGeneration;
  const owner = currentDoctor();
  for (const base of bases) {
    try {
      const res = await authFetch(`${base}/org/public?_=${Date.now()}`, {
        signal: AbortSignal.timeout(4000),
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`org public failed (${res.status})`);
      const body = (await res.json()) as Partial<OrgPublic> & {
        features?: Partial<OrgPublic["features"]>;
        brand?: Partial<OrgPublic["brand"]>;
        sponsor?: unknown;
      };
      // An older request must not replace a newer answer or restore data after sign-out.
      if (generation === cacheGeneration && owner !== currentDoctor()) return loadOrgPublic();
      if (generation !== cacheGeneration || sequence < appliedSequence) {
        return getOrgPublicCached();
      }
      const switched = owner !== cachedFor;
      cachedFor = owner;
      appliedSequence = sequence;
      const prevSig = cached ? orgSignature(cached) : "";
      cached = {
        brand: {
          color: body.brand?.color || DEFAULTS.brand.color,
          soft: body.brand?.soft || DEFAULTS.brand.soft,
          hover: body.brand?.hover || DEFAULTS.brand.hover,
        },
        features: {
          helper: body.features?.helper !== false,
          helperDiagnose: body.features?.helperDiagnose !== false,
          library: body.features?.library !== false,
          dictation: body.features?.dictation !== false,
          anatomy3d: body.features?.anatomy3d !== false,
          medicineSearch: body.features?.medicineSearch !== false,
          prescriptionSign: body.features?.prescriptionSign !== false,
          patientRegister: body.features?.patientRegister !== false,
          queue: body.features?.queue !== false,
          share: body.features?.share !== false,
          print: body.features?.print !== false,
          syncPush: body.features?.syncPush !== false,
          appointments: body.features?.appointments !== false,
          printProfiles: body.features?.printProfiles !== false,
          assistants: body.features?.assistants !== false,
          chambers: body.features?.chambers !== false,
          doctorItems: body.features?.doctorItems !== false,
          eyeGlass: body.features?.eyeGlass !== false,
          dentalChart: body.features?.dentalChart !== false,
          dietChart: body.features?.dietChart !== false,
          physiotherapy: body.features?.physiotherapy !== false,
          whatsapp: body.features?.whatsapp !== false,
          queueScreen: body.features?.queueScreen !== false,
          visitFees: body.features?.visitFees !== false,
          assistantPresence: body.features?.assistantPresence !== false,
          dayClose: body.features?.dayClose !== false,
        },
        tourMode: body.tourMode === true,
        maintenanceMode: body.maintenanceMode === true,
        bannerMessage: typeof body.bannerMessage === "string" ? body.bannerMessage : "",
        ...keepLimits(asLimits(body), !!owner),
        sponsor: asSponsor(body.sponsor),
        pharmaBinds: keepBinds(body.pharmaBinds),
      };
      applyOrgBrand(cached.brand);
      if (switched || orgSignature(cached) !== prevSig) notifyOrgPublic();
      return cached;
    } catch (err) {
      lastErr = err;
    }
  }
  // Keep last good cache if we already loaded once; don't wipe locks on a blip.
  if (cached) return cached;
  if (generation !== cacheGeneration || sequence < appliedSequence) {
    return offlineControls();
  }
  void lastErr;
  cached = offlineControls();
  applyOrgBrand(DEFAULTS.brand);
  notifyOrgPublic();
  return cached;
}

/** The signed-in doctor's spotlight; never one loaded for someone else or before sign-in. */
export function getMySponsor(): OrgSponsor {
  return cached && cachedFor && cachedFor === currentDoctor() ? cached.sponsor : DEFAULT_SPONSOR;
}

/** Spotlight for the last doctor on this device. Null when the server cannot be reached. */
export async function loadLoginSponsor(doctorId: string): Promise<OrgSponsor | null> {
  if (!doctorId) return DEFAULT_SPONSOR;
  const body = { doctorId: doctorId.slice(0, 64) };
  for (const base of resolveOrgApiBases()) {
    try {
      const res = await fetch(`${base}/org/sponsor/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(4000),
        cache: "no-store",
      });
      // Older servers only had a spotlight for everybody here.
      if (res.status === 404) return DEFAULT_SPONSOR;
      if (!res.ok) continue;
      return asSponsor(((await res.json()) as { sponsor?: unknown }).sponsor);
    } catch {
      /* try the next address */
    }
  }
  return null;
}
