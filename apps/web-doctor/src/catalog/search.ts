/**
 * In-memory search over the catalogue packs (FEATURE_PLAN §7.3, §8.4).
 *
 * Built once from IndexedDB after login. Terms are deduplicated per section
 * by label: the same "Fever" in ten specialties is one suggestion, carrying
 * the best rank for this doctor. Order:
 *   1. the text typed in full
 *   2. terms ranked for the doctor's field or for general practice, then the
 *      rest of those lists, then other specialties; in each, names starting
 *      with the text, then a later word starting with it ("pain": Back pain).
 *      A single letter puts every name starting with it first.
 *   3. the text inside a word
 * and within each: specialty, platform score (admin-editable), shorter, alphabetical.
 *
 * Search text is folded and the lists are put in rank order once, when the
 * catalogue loads. A keystroke is one pass over ready strings that drops each
 * hit into its place: nothing is split or sorted while typing.
 *
 * Medicines: the brand typed in full, then sponsored, then this doctor's own
 * by score, then the rest by match and platform boost (medicineOrder.ts).
 */

import type { PresetGroupItem } from "../groups/apply";
import type { Blocker } from "./blockRules";
import { termDetails, type TermDetails } from "./clinicalRules";
import { ownScore, type MedicineRow } from "./medicineDb";
import { INSIDE_GENERIC, medicineKeys, medicineQuery, medicineTier, type MedicineKeys } from "./medicineMatch";
import { specialtyMedicines, specialtyTier } from "./specialtyFamily";
import { activeBinds, isBoundProduct, orderMedicines, sponsoredFirst, type Bind } from "./medicineOrder";
import { fold, INSIDE, matchText, NO_MATCH, STARTS, textQuery } from "./textMatch";

export type TermSection = "cc" | "hx" | "oe" | "inv" | "dx" | "plan" | "physio" | "diet" | "adv" | "fu" | "rxnote" | "sheet";

export type CatalogTerm = {
  id: string;
  section: TermSection;
  /** Specialty of the best-ranked copy. */
  specialty: string;
  label: string;
  labelBn?: string;
  code?: string;
  subType?: string;
  score: number;
  meta?: Record<string, unknown>;
  /** 2 = doctor's specialty, 1 = general lists or all specialties, 0 = other. */
  tier: number;
  /** Order in an empty box: the field's scored terms, the field's own words, general scored terms, then the rest (0). */
  quick: number;
  /** Lower-case label, for match tiers. */
  key: string;
  /** Folded label + Bangla + code + synonyms (textMatch.ts). */
  hay: string;
  /** Folded synonyms: one typed in full counts as the start of the name. */
  synonyms?: string[];
};

/** Term sections, plus medicine groups and whole-prescription templates. */
export type CatalogGroupSection = TermSection | "rx" | "all";

export type CatalogGroup = {
  id: string;
  section: CatalogGroupSection;
  specialty: string;
  name: string;
  items: PresetGroupItem[];
  score: number;
  tier: number;
};

export type CatalogMedicine = {
  id: string;
  brand: string;
  generic: string;
  strength: string;
  form: string;
  company: string;
  boost: number;
  rank: number;
  priceBdt: number | null;
  /** Pharma-bound product shown for this search. */
  sponsored?: boolean;
  b: string;
  g: string;
};

type TermsBody = { version: string; columns: string[]; terms: unknown[][]; groups: Omit<CatalogGroup, "tier">[] };

/**
 * History presets came from DigitalRx's medical history (DM, HTN, CKD…) and
 * carry no type: they are past medical history. "Notes" was DigitalRx's
 * free-notes box, not a condition; every history item has its own note.
 */
const HX_UNTYPED = "medical";
const HX_NOT_TERMS = new Set(["notes"]);

/** Up to this score a preset only came with an imported list; nobody ranked it. */
const LIST_SCORE = 3;

const byRank = (a: { tier: number; score: number; key?: string; label?: string }, b: typeof a) =>
  b.tier - a.tier || b.score - a.score || (a.key ?? a.label ?? "").length - (b.key ?? b.label ?? "").length || (a.key ?? "").localeCompare(b.key ?? "");

export class CatalogIndex {
  readonly termsVersion: string;
  /** Per section, best copy of each label, sorted by rank (no query). */
  private bySection = new Map<TermSection, CatalogTerm[]>();
  /** Terms with admin details, by section and label. */
  private details = new Map<string, TermDetails>();
  private groups: CatalogGroup[] = [];
  private meds: CatalogMedicine[] = [];
  /** The medicines with their search text, best-ranked first. */
  private searchable: { m: CatalogMedicine; keys: MedicineKeys }[] = [];
  /** Terms of the sections (and sub-type) searched so far, in rank order. */
  private pools = new Map<string, CatalogTerm[]>();
  private own: CatalogMedicine[] | null = null;
  readonly termCount: number;

  constructor(terms: TermsBody | null, meds: MedicineRow[] | null, private readonly doctorSpecialty: string) {
    this.termsVersion = terms?.version ?? "";
    let n = 0;
    if (terms) {
      const col = (name: string) => terms.columns.indexOf(name);
      const [cId, cSec, cSpec, cLabel, cBn, cCode, cSub, cScore, cMeta] = ["id", "section", "specialty", "label", "labelBn", "code", "subType", "score", "meta"].map(col);
      const best = new Map<string, CatalogTerm>();
      const tiers = new Map<string, number>();
      const tierOf = (s: string) => tiers.get(s) ?? tiers.set(s, specialtyTier(doctorSpecialty, s)).get(s)!;
      // Every pack carries the same common list at a low score, so a doctor's own copy says little by itself.
      const shared = new Set<string>();
      for (const r of terms.terms) {
        const label = String(r[cLabel] ?? "");
        if (!label) continue;
        const section = r[cSec] as TermSection;
        const specialty = String(r[cSpec] ?? "");
        const key = label.toLowerCase();
        if (section === "hx" && HX_NOT_TERMS.has(key)) continue;
        const subType = r[cSub] ? String(r[cSub]) : section === "hx" ? HX_UNTYPED : "";
        const t: CatalogTerm = {
          id: String(r[cId]),
          section,
          specialty,
          label,
          ...(r[cBn] ? { labelBn: String(r[cBn]) } : {}),
          ...(r[cCode] ? { code: String(r[cCode]) } : {}),
          ...(subType ? { subType } : {}),
          ...(r[cMeta] && typeof r[cMeta] === "object" ? { meta: r[cMeta] as Record<string, unknown> } : {}),
          score: Number(r[cScore]) || 0,
          tier: tierOf(specialty),
          quick: 0,
          key,
          hay: `${fold(label)}${fold(String(r[cBn] ?? ""))}${fold(String(r[cCode] ?? ""))}`,
        };
        if (t.meta?.synonyms) {
          t.synonyms = termDetails(t.meta).synonyms.map(fold);
          t.hay += t.synonyms.join("");
        }
        // Sheet lists stay separate per list.
        const k = `${section}|${t.subType ?? ""}|${key}`;
        if (t.tier < 2) shared.add(k);
        const prev = best.get(k);
        t.quick = Math.max(prev?.quick ?? 0, t.tier && t.score > LIST_SCORE ? t.tier * 1000 + t.score : 0);
        if (!prev || byRank(t, prev) < 0) best.set(k, t);
        else prev.quick = t.quick;
      }
      for (const [k, t] of best) {
        if (t.tier === 2 && !shared.has(k)) t.quick ||= 1500;
        const list = this.bySection.get(t.section) ?? this.bySection.set(t.section, []).get(t.section)!;
        list.push(t);
        n++;
      }
      for (const list of this.bySection.values()) {
        list.sort(byRank);
        // The best-ranked copy of a label gives its details.
        const seen = new Set<string>();
        for (const t of list) {
          const k = `${t.section}|${t.key.trim()}`;
          if (seen.has(k)) continue;
          seen.add(k);
          if (t.meta) this.details.set(k, termDetails(t.meta));
        }
      }
      this.groups = (terms.groups ?? [])
        .map((g) => ({ ...g, tier: specialtyTier(doctorSpecialty, g.specialty) }))
        .sort((a, b) => b.tier - a.tier || b.score - a.score || a.name.localeCompare(b.name));
    }
    this.termCount = n;
    if (meds) {
      this.meds = meds.map((r) => ({
        id: r.id,
        brand: r.brand,
        generic: r.generic,
        strength: r.strength,
        form: r.form,
        company: r.company,
        boost: r.boostScore,
        rank: r.searchRank,
        priceBdt: r.priceBdt,
        b: r.b,
        g: r.g,
      }));
      // 44k medicines share a few thousand generics, strengths and forms: each is folded once.
      const folded = new Map<string, string>();
      const foldOnce = (s: string) => folded.get(s) ?? folded.set(s, fold(s)).get(s)!;
      this.searchable = this.meds
        .map((m) => ({ m, keys: medicineKeys(m, foldOnce), form: formOrder(m.form) }))
        .sort((x, y) => y.m.boost - x.m.boost || x.m.rank - y.m.rank || x.form - y.form || (x.m.b < y.m.b ? -1 : x.m.b > y.m.b ? 1 : 0));
    }
  }

  get hasTerms(): boolean {
    return this.termCount > 0;
  }

  get hasMedicines(): boolean {
    return this.meds.length > 0;
  }

  get medicineCount(): number {
    return this.meds.length;
  }

  /** Has terms here (of this sub-type, when given), from any specialty. */
  hasIn(sections: TermSection[], subType?: string): boolean {
    return this.pool(sections, subType).length > 0;
  }

  sectionCount(section: TermSection): number {
    return this.bySection.get(section)?.length ?? 0;
  }

  private pool(sections: TermSection[], subType?: string): CatalogTerm[] {
    const key = `${sections.join(",")}|${subType ?? ""}`;
    let pool = this.pools.get(key);
    if (!pool) {
      pool = sections.flatMap((s) => this.bySection.get(s) ?? []);
      if (subType) pool = pool.filter((t) => t.subType === subType);
      if (sections.length > 1) pool.sort(byRank);
      this.pools.set(key, pool);
    }
    return pool;
  }

  /** Best-ranked terms with no query (the section's quick picks). */
  top(sections: TermSection[], limit = 25, subType?: string): CatalogTerm[] {
    const all = this.pool(sections, subType);
    // Another specialty's terms are found by typing; they are not suggestions.
    return all.filter((t) => t.tier > 0 || t.section === "sheet").sort((a, b) => b.quick - a.quick || byRank(a, b)).slice(0, limit);
  }

  /** Terms matching every typed word, best first. */
  search(sections: TermSection[], query: string, limit = 50, subType?: string): CatalogTerm[] {
    const q = query.trim().toLowerCase();
    if (!q) return this.top(sections, limit, subType);
    const typed = textQuery(q);
    const single = typed.text.length === 2;
    // 0 typed in full, 1-6 a word starts with it, 7-8 inside a word. The pool is in rank order, so each place is too.
    const places: CatalogTerm[][] = Array.from({ length: 9 }, () => []);
    for (const t of this.pool(sections, subType)) {
      let m = matchText(t.hay, typed);
      if (m === NO_MATCH) continue;
      if (t.key === q) {
        places[0].push(t);
        continue;
      }
      if (m === INSIDE) {
        places[t.tier > 0 ? 7 : 8].push(t);
        continue;
      }
      if (t.synonyms?.includes(typed.text)) m = STARTS;
      const near = t.tier === 0 ? 2 : t.score > LIST_SCORE ? 0 : 1;
      places[1 + (single ? m * 3 + near : near * 2 + m)].push(t);
    }
    return places.flat().slice(0, limit);
  }

  /** The admin's details for a preset term with this label. */
  detailsFor(section: TermSection, label: string): TermDetails | undefined {
    return this.details.get(`${section}|${label.trim().toLowerCase()}`);
  }

  groupsFor(section: CatalogGroupSection, limit = 20): CatalogGroup[] {
    return this.groups.filter((g) => g.section === section).slice(0, limit);
  }

  /** Medicines matching the query by name, or name with strength or form (medicineMatch.ts), from one letter. */
  searchMedicines(query: string, limit = 50, block?: Blocker, binds: Bind[] = []): CatalogMedicine[] {
    const q = query.trim().toLowerCase();
    if (!q || block?.blocksQuery(q)) return [];
    const typed = medicineQuery(q);
    // One list per match tier, each in rank order already.
    const tiers: CatalogMedicine[][] = Array.from({ length: 6 }, () => []);
    /** Generics of the brands typed: a rival brand of a bound generic also brings up the bound product. */
    const rivals = new Set<string>();
    for (const { m, keys } of this.searchable) {
      const t = medicineTier(keys, typed);
      if (t < 0 || block?.blocks(m)) continue;
      tiers[t].push(m);
      if (binds.length && (t < 5 || typed.length >= INSIDE_GENERIC) && keys.brand.includes(typed.words[0])) rivals.add(m.g);
    }
    const active = binds.length ? activeBinds(binds, q, [...rivals].map((generic) => ({ brand: "", generic }))) : [];
    const sponsored = new Set(active.flatMap((b) => this.productsOf(binds, b)).filter((m) => !block?.blocks(m)));
    const seen = new Set<string>();
    const out: CatalogMedicine[] = [];
    const ordered = orderMedicines([...new Set([...tiers.flat(), ...sponsored])], q, { sponsored: (m) => sponsored.has(m), own: ownScore });
    for (const m of ordered) {
      if (block?.blocks(m)) continue;
      const k = `${m.b}|${m.form.toLowerCase()}|${m.strength.toLowerCase()}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(sponsored.has(m) ? { ...m, sponsored: true } : m);
      if (out.length >= limit) break;
    }
    return out;
  }

  private bound: { binds: Bind[]; products: Map<Bind, CatalogMedicine[]> } | null = null;

  /** The products of one bind, looked up once for each list of binds. */
  private productsOf(binds: Bind[], bind: Bind): CatalogMedicine[] {
    if (this.bound?.binds !== binds) {
      this.bound = { binds, products: new Map(binds.map((b) => [b, this.searchable.filter(({ m }) => isBoundProduct(m, b)).map(({ m }) => m)])) };
    }
    return this.bound.products.get(bind) ?? [];
  }

  private sponsors: { binds: Bind[]; list: CatalogMedicine[] } | null = null;

  /** For an empty search box: this doctor's sponsored medicines, which always come first. */
  sponsoredMedicines(binds: Bind[], block?: Blocker): CatalogMedicine[] {
    if (!binds.length) return [];
    if (this.sponsors?.binds !== binds) {
      const mine = this.meds
        .filter((m) => binds.some((b) => isBoundProduct(m, b)))
        .sort((a, b) => b.boost - a.boost || a.rank - b.rank || formOrder(a.form) - formOrder(b.form) || a.b.localeCompare(b.b));
      this.sponsors = { binds, list: sponsoredFirst(mine, binds).map((m) => ({ ...m, sponsored: true })) };
    }
    return this.sponsors.list.filter((m) => !block?.blocks(m));
  }

  /** For an empty search box: medicines the doctor's field usually writes, then platform-boosted ones (admin score). One chip per brand + form + strength. */
  topMedicines(limit = 25, block?: Blocker): CatalogMedicine[] {
    const seen = new Set<string>();
    const out: CatalogMedicine[] = [];
    const own = (this.own ??= specialtyMedicines(this.meds, this.doctorSpecialty, 40)).filter((m) => !block?.blocks(m)).slice(0, limit);
    const ranked = this.meds
      .filter((m) => m.boost > 0 || m.rank < 1000)
      .sort((a, b) => b.boost - a.boost || a.rank - b.rank || formOrder(a.form) - formOrder(b.form));
    for (const m of [...own, ...ranked]) {
      if (block?.blocks(m)) continue;
      const k = `${m.b}|${m.form.toLowerCase()}|${m.strength.toLowerCase()}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(m);
      if (out.length >= limit) break;
    }
    return out;
  }

  private generics: { generic: string; brands: number }[] | null = null;

  /** Generics with the most brands on the market: a fair "commonly prescribed" guess when there is no score yet. */
  commonGenerics(limit = 25): { generic: string; brands: number }[] {
    this.generics ??= this.countGenerics();
    return this.generics.slice(0, limit);
  }

  private allowed: { block: Blocker; list: { generic: string; brands: number }[] } | null = null;

  private countGenerics(block?: Blocker): { generic: string; brands: number }[] {
    const brands = new Map<string, { generic: string; set: Set<string> }>();
    for (const m of this.meds) {
      if (!m.g || block?.blocks(m)) continue;
      const e = brands.get(m.g) ?? brands.set(m.g, { generic: m.generic, set: new Set() }).get(m.g)!;
      e.set.add(m.b);
    }
    return [...brands.values()]
      .map((e) => ({ generic: e.generic, brands: e.set.size }))
      .sort((a, b) => b.brands - a.brands || a.generic.localeCompare(b.generic));
  }

  /** Generics whose name matches the query (starts-with first, then a later word, then inside a word), most brands first. Empty query = all. */
  findGenerics(query: string, limit = 25, block?: Blocker): { generic: string; brands: number }[] {
    if (block?.blocksQuery(query.trim().toLowerCase())) return [];
    if (block && this.allowed?.block !== block) this.allowed = { block, list: this.countGenerics(block) };
    const all = block ? this.allowed!.list : this.commonGenerics(Number.MAX_SAFE_INTEGER);
    if (!query.trim()) return all.slice(0, limit);
    const q = textQuery(query);
    const places: (typeof all)[] = [[], [], []];
    for (const g of all) {
      const m = matchText(fold(g.generic), q);
      if (m !== NO_MATCH) places[m].push(g);
    }
    return places.flat().slice(0, limit);
  }

  /** Every medicine of one generic: sponsored first, then this doctor's own by score, then best-ranked (one row per brand + form + strength). */
  medicinesForGeneric(generic: string, limit = 50, binds: Bind[] = [], block?: Blocker): CatalogMedicine[] {
    const g = generic.trim().toLowerCase();
    const seen = new Set<string>();
    return this.meds
      .filter((m) => m.g === g && !block?.blocks(m))
      .map((m) => (binds.some((b) => isBoundProduct(m, b)) ? { ...m, sponsored: true } : m))
      .map((m) => ({ m, own: ownScore(m) }))
      .sort((x, y) => Number(!!y.m.sponsored) - Number(!!x.m.sponsored) || y.own - x.own || y.m.boost - x.m.boost || x.m.rank - y.m.rank || formOrder(x.m.form) - formOrder(y.m.form) || x.m.b.localeCompare(y.m.b))
      .map((x) => x.m)
      .filter((m) => {
        const k = `${m.b}|${m.form.toLowerCase()}|${m.strength.toLowerCase()}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .slice(0, limit);
  }

  private byId: Map<string, CatalogMedicine> | null = null;

  medicineById(id: string): CatalogMedicine | undefined {
    return (this.byId ??= new Map(this.meds.map((m) => [m.id, m]))).get(id);
  }

  allMedicines(): readonly CatalogMedicine[] {
    return this.meds;
  }
}

const FORMS = ["tab", "cap", "syr", "susp", "drop", "inj", "cream", "oint", "inhal", "supp"];
function formOrder(form: string): number {
  const f = form.toLowerCase();
  const i = FORMS.findIndex((x) => f.startsWith(x) || f.includes(x));
  return i < 0 ? FORMS.length : i;
}
