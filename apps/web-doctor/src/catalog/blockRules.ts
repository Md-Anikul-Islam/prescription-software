/**
 * Super Admin's medicine blocklist. Pure, with no imports, so it is tested on
 * its own. Keep the matching in step with apps/api/src/org/blocklist.ts.
 *
 *   brand    that brand, in every strength and form
 *   generic  every medicine with that ingredient (all of them for "A + B"), salts and combinations included
 *   company  every medicine of that company, all its plants included
 *   term     any medicine whose brand, generic or company contains the text (the earlier free-text list)
 */

export type BlockKind = "brand" | "generic" | "company" | "term";
export type BlockRule = { kind: BlockKind; value: string };

export type BlockCandidate = { id?: string | null; medicineId?: string | null; brand?: string | null; generic?: string | null; company?: string | null };

const KINDS: BlockKind[] = ["brand", "generic", "company", "term"];

/** Structured rules, or the plain terms an older server sends. */
export function asBlockRules(rules: unknown, terms?: unknown): BlockRule[] {
  const out: BlockRule[] = [];
  const seen = new Set<string>();
  const push = (kind: BlockKind, raw: unknown) => {
    const value = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, 160) : "";
    const key = `${kind}:${value.toLowerCase()}`;
    if (!value || seen.has(key)) return;
    seen.add(key);
    out.push({ kind, value });
  };
  if (Array.isArray(rules)) {
    for (const r of rules as Partial<BlockRule>[]) if (r && KINDS.includes(r.kind as BlockKind)) push(r.kind as BlockKind, r.value);
  } else if (Array.isArray(terms)) {
    for (const t of terms) push("term", t);
  }
  return out;
}

/** Lower-case words between single spaces, padded so " x ".includes finds whole words. */
const words = (s: string | null | undefined) =>
  ` ${String(s ?? "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim()} `;
const brandKey = (s: string | null | undefined) => String(s ?? "").normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
const exactKey = (s: string | null | undefined) => words(s).trim() || brandKey(s);

const NEXT_IS_DOSE = /^(\d|mg\b|ml\b|tab\b|tabs\b|tablet|cap\b|caps\b|capsule|syr\b|syp\b|syrup|susp|drop|inj|cream|oint|inhaler|supp)/;
const FORM_PREFIX = /^(tab|tabs|tablet|cap|caps|capsule|syp|syr|syrup|susp|suspension|inj|injection|drop|drops|cream|oint|ointment|gel|inhaler|supp) (?=\S)/;

/** "Tab. Napa 500 mg" → "napa 500 mg". */
const typedName = (s: string) => exactKey(s).replace(FORM_PREFIX, "");
/** A hand-typed name for this brand: the brand itself, or the brand and a dose. */
const namesBrand = (typed: string, brand: string) => typed === brand || (typed.startsWith(`${brand} `) && NEXT_IS_DOSE.test(typed.slice(brand.length + 1)));

const ingredients = (v: string) => v.split("+").map(words).filter((w) => w.trim());

export type Blocker = {
  active: boolean;
  rules: BlockRule[];
  /** Only old free-text terms hide every result for a query. */
  blocksQuery: (q: string) => boolean;
  /** A catalogue medicine, with all its fields. */
  blocks: (m: BlockCandidate) => boolean;
  blocksGeneric: (generic: string) => boolean;
  /** A name typed by hand, or a line known only by its name. */
  blocksName: (name: string) => boolean;
};

export const brandIndexKey = typedName;

/** `affected` holds brand names (brandIndexKey) of blocked catalogue medicines, for lines known only by name. */
export function makeBlocker(rules: BlockRule[], affected: Iterable<string> = []): Blocker {
  const brands = rules.filter((r) => r.kind === "brand").map((r) => exactKey(r.value));
  const brandSet = new Set(brands);
  const generics = rules.filter((r) => r.kind === "generic").map((r) => ingredients(r.value)).filter((g) => g.length);
  const companies = rules.filter((r) => r.kind === "company").map((r) => words(r.value));
  const terms = rules.filter((r) => r.kind === "term").map((r) => r.value.toLowerCase());
  const named = new Set(affected);
  const active = rules.length > 0 || named.size > 0;

  const hasTerm = (s: string | null | undefined) => !!s && terms.some((t) => s.toLowerCase().includes(t));
  const hasGeneric = (s: string | null | undefined) => {
    if (!s || !generics.length) return false;
    const w = words(s);
    return generics.some((g) => g.every((i) => w.includes(i)));
  };
  const knownName = (typed: string) => {
    if (!named.size) return false;
    if (named.has(typed)) return true;
    // "napa 500 mg": try each shorter head before a dose.
    const parts = typed.split(" ");
    for (let i = 1; i < parts.length; i++) if (NEXT_IS_DOSE.test(parts[i]) && named.has(parts.slice(0, i).join(" "))) return true;
    return false;
  };

  return {
    active,
    rules,
    blocksQuery: (q) => hasTerm(q),
    blocksGeneric: (g) => active && (hasGeneric(g) || hasTerm(g)),
    blocks: (m) => {
      if (!active) return false;
      if (brandSet.size && brandSet.has(exactKey(m.brand))) return true;
      if (hasGeneric(m.generic) || hasGeneric(m.brand)) return true;
      if (companies.length && m.company) {
        const w = words(m.company);
        if (companies.some((c) => w.includes(c))) return true;
      }
      return terms.length > 0 && hasTerm(`${m.brand ?? ""} ${m.generic ?? ""} ${m.company ?? ""}`);
    },
    blocksName: (name) => {
      if (!active) return false;
      // An old line may name alternates: "Napa / Tab. Ace 500 mg".
      if (name.includes(" / ") && name.split(" / ").some(nameBlocked)) return true;
      return nameBlocked(name);
    },
  };

  function nameBlocked(name: string): boolean {
      const plain = exactKey(name);
      const typed = typedName(name);
      if (!typed) return false;
      return brands.some((b) => b === plain || namesBrand(plain, b) || namesBrand(typed, b)) || hasGeneric(typed) || hasTerm(name) || knownName(typed) || knownName(plain);
  }
}

type Named = { medicineId?: string; brand: string; generic: string };
export type BlockLine = Named & { alternates?: Named[]; steps?: { med?: Named }[] };

/**
 * Lines without blocked medicines. A blocked main medicine drops its line. A blocked
 * step medicine drops the steps from there on: their doses belong to that medicine.
 */
export function withoutBlocked<L extends BlockLine>(lines: readonly L[], blocked: (m: Named) => boolean): { lines: L[]; dropped: string[] } {
  const dropped: string[] = [];
  const out = (m: Named) => {
    if (!blocked(m)) return false;
    if (!dropped.includes(m.brand)) dropped.push(m.brand);
    return true;
  };
  const kept: L[] = [];
  for (const l of lines) {
    if (out(l)) continue;
    let next = l;
    const alts = l.alternates?.filter((a) => !out(a));
    if (alts && alts.length !== l.alternates!.length) {
      next = { ...next, alternates: alts };
      if (!alts.length) delete next.alternates;
    }
    const cut = l.steps?.findIndex((s) => s.med && out(s.med)) ?? -1;
    if (cut >= 0) {
      next = { ...next, steps: l.steps!.slice(0, cut) };
      if (!cut) delete next.steps;
    }
    kept.push(next);
  }
  return { lines: kept, dropped };
}

/** Why a prescription may have too many medicines, or "". */
export function overRxLimit(lines: readonly { brand: string }[], max: number): string {
  const n = lines.filter((l) => l.brand.trim()).length;
  if (n <= max) return "";
  const extra = n - max;
  return `A prescription can have up to ${max} medicine${max === 1 ? "" : "s"}. Remove ${extra} to save.`;
}
