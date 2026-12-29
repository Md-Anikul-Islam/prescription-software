/**
 * In-memory search over the catalogue packs (FEATURE_PLAN §7.3, §8.4).
 *
 * Built once from IndexedDB after login. Terms are deduplicated per section
 * by label: the same "Fever" in ten specialties is one suggestion, carrying
 * the best rank for this doctor. Order:
 *   1. match tier while typing: exact > starts with > a word starts with > contains
 *   2. specialty: the doctor's own > general practice lists > the rest
 *   3. platform score (admin-editable), highest first
 *   4. shorter, then alphabetical
 * A linear scan over precomputed lower-case strings: ~16k investigation terms
 * or ~44k medicines answer a keystroke in a few milliseconds.
 *
 * Medicines: the brand typed in full, then sponsored, then this doctor's own
 * by score, then the rest by match and platform boost (medicineOrder.ts).
 */

import type { PresetGroupItem } from "../groups/apply";
import { termDetails, type TermDetails } from "./clinicalRules";
import { ownScore, type MedicineRow } from "./medicineDb";
import { specialtyMedicines, specialtyTier } from "./specialtyFamily";
import { activeBinds, isBoundProduct, orderMedicines, sponsoredFirst, type Bind } from "./medicineOrder";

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
  /** Lower-case label + Bangla + code, for word matching. */
  hay: string;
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
          hay: `${key} ${String(r[cBn] ?? "").toLowerCase()} ${String(r[cCode] ?? "").toLowerCase()}`,
        };
        if (t.meta?.synonyms) t.hay += ` ${termDetails(t.meta).synonyms.join(" ").toLowerCase()}`;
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
    return this.pool(sections, subType).some((l) => l.length > 0);
  }

  sectionCount(section: TermSection): number {
    return this.bySection.get(section)?.length ?? 0;
  }

  private pool(sections: TermSection[], subType?: string): CatalogTerm[][] {
    return sections.map((s) => {
      const list = this.bySection.get(s) ?? [];
      return subType ? list.filter((t) => t.subType === subType) : list;
    });
  }

  /** Best-ranked terms with no query (the section's quick picks). */
  top(sections: TermSection[], limit = 25, subType?: string): CatalogTerm[] {
    const all = this.pool(sections, subType).flat();
    // Another specialty's terms are found by typing; they are not suggestions.
    return all.filter((t) => t.tier > 0 || t.section === "sheet").sort((a, b) => b.quick - a.quick || byRank(a, b)).slice(0, limit);
  }

  /** Terms matching every typed word, best first. */
  search(sections: TermSection[], query: string, limit = 50, subType?: string): CatalogTerm[] {
    const q = query.trim().toLowerCase();
    if (!q) return this.top(sections, limit, subType);
    const words = q.split(/\s+/);
    const hits: { t: CatalogTerm; m: number }[] = [];
    for (const list of this.pool(sections, subType)) {
      for (const t of list) {
        if (!words.every((w) => t.hay.includes(w))) continue;
        const m = t.key === q ? 0 : t.key.startsWith(q) || (t.meta?.synonyms && termDetails(t.meta).synonyms.some((s) => s.toLowerCase() === q)) ? 1 : t.key.split(/[\s/(,-]+/).some((w) => w.startsWith(words[0])) ? 2 : 3;
        hits.push({ t, m });
      }
    }
    hits.sort((a, b) => a.m - b.m || byRank(a.t, b.t));
    return hits.slice(0, limit).map((h) => h.t);
  }

  /** The admin's details for a preset term with this label. */
  detailsFor(section: TermSection, label: string): TermDetails | undefined {
    return this.details.get(`${section}|${label.trim().toLowerCase()}`);
  }

  groupsFor(section: CatalogGroupSection, limit = 20): CatalogGroup[] {
    return this.groups.filter((g) => g.section === section).slice(0, limit);
  }

  /** Medicines matching the query: brand exact, brand starts, generic starts, word starts; contains only from 4 letters so "ace" is not every Paracetamol. */
  searchMedicines(query: string, limit = 50, blocklist: string[] = [], binds: Bind[] = []): CatalogMedicine[] {
    const q = query.trim().toLowerCase();
    if (!q || blocklist.some((b) => b && q.includes(b.toLowerCase()))) return [];
    const hits: { m: CatalogMedicine; t: number }[] = [];
    const wordStart = (s: string) => s.split(/[\s+\-/]+/).some((w) => w.startsWith(q));
    for (const m of this.meds) {
      let t: number;
      if (m.b === q) t = 0;
      else if (m.b.startsWith(q)) t = 1;
      else if (m.g.startsWith(q)) t = 2;
      else if (wordStart(m.b)) t = 3;
      else if (wordStart(m.g)) t = 3;
      else if (q.length >= 4 && m.b.includes(q)) t = 5;
      else if (q.length >= 4 && m.g.includes(q)) t = 4;
      else continue;
      hits.push({ m, t });
    }
    // A rival brand of a bound generic also brings up the bound product.
    const active = binds.length ? activeBinds(binds, q, hits.filter((h) => h.m.b.includes(q)).map((h) => h.m)) : [];
    const sponsored = new Set(active.length ? this.meds.filter((m) => active.some((b) => isBoundProduct(m, b))) : []);
    const found = new Set(hits.map((h) => h.m));
    for (const m of sponsored) if (!found.has(m)) hits.push({ m, t: 6 });
    hits.sort((a, b) => a.t - b.t || b.m.boost - a.m.boost || a.m.rank - b.m.rank || formOrder(a.m.form) - formOrder(b.m.form) || a.m.b.localeCompare(b.m.b));
    const seen = new Set<string>();
    const out: CatalogMedicine[] = [];
    const ordered = orderMedicines(hits.map((h) => h.m), q, { sponsored: (m) => sponsored.has(m), own: ownScore });
    for (const m of ordered) {
      const k = `${m.b}|${m.form.toLowerCase()}|${m.strength.toLowerCase()}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(sponsored.has(m) ? { ...m, sponsored: true } : m);
      if (out.length >= limit) break;
    }
    return out;
  }

  private sponsors: { binds: Bind[]; list: CatalogMedicine[] } | null = null;

  /** For an empty search box: this doctor's sponsored medicines, which always come first. */
  sponsoredMedicines(binds: Bind[], blocklist: string[] = []): CatalogMedicine[] {
    if (!binds.length) return [];
    if (this.sponsors?.binds !== binds) {
      const mine = this.meds
        .filter((m) => binds.some((b) => isBoundProduct(m, b)))
        .sort((a, b) => b.boost - a.boost || a.rank - b.rank || formOrder(a.form) - formOrder(b.form) || a.b.localeCompare(b.b));
      this.sponsors = { binds, list: sponsoredFirst(mine, binds).map((m) => ({ ...m, sponsored: true })) };
    }
    const blocked = blocklist.map((b) => b.toLowerCase()).filter(Boolean);
    return this.sponsors.list.filter((m) => !blocked.some((b) => `${m.b} ${m.g} ${m.company.toLowerCase()}`.includes(b)));
  }

  /** For an empty search box: medicines the doctor's field usually writes, then platform-boosted ones (admin score). One chip per brand + form + strength. */
  topMedicines(limit = 25): CatalogMedicine[] {
    const seen = new Set<string>();
    const out: CatalogMedicine[] = [];
    const own = (this.own ??= specialtyMedicines(this.meds, this.doctorSpecialty, 40)).slice(0, limit);
    const ranked = this.meds
      .filter((m) => m.boost > 0 || m.rank < 1000)
      .sort((a, b) => b.boost - a.boost || a.rank - b.rank || formOrder(a.form) - formOrder(b.form));
    for (const m of [...own, ...ranked]) {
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
    if (!this.generics) {
      const brands = new Map<string, { generic: string; set: Set<string> }>();
      for (const m of this.meds) {
        if (!m.g) continue;
        const e = brands.get(m.g) ?? brands.set(m.g, { generic: m.generic, set: new Set() }).get(m.g)!;
        e.set.add(m.b);
      }
      this.generics = [...brands.values()]
        .map((e) => ({ generic: e.generic, brands: e.set.size }))
        .sort((a, b) => b.brands - a.brands || a.generic.localeCompare(b.generic));
    }
    return this.generics.slice(0, limit);
  }

  /** Generics whose name matches the query (starts-with first), most brands first. Empty query = all. */
  findGenerics(query: string, limit = 25): { generic: string; brands: number }[] {
    const all = this.commonGenerics(Number.MAX_SAFE_INTEGER);
    const q = query.trim().toLowerCase();
    if (!q) return all.slice(0, limit);
    const starts: typeof all = [];
    const has: typeof all = [];
    for (const g of all) {
      const n = g.generic.toLowerCase();
      if (n.startsWith(q)) starts.push(g);
      else if (n.includes(q)) has.push(g);
    }
    return [...starts, ...has].slice(0, limit);
  }

  /** Every medicine of one generic: sponsored first, then this doctor's own by score, then best-ranked (one row per brand + form + strength). */
  medicinesForGeneric(generic: string, limit = 50, binds: Bind[] = []): CatalogMedicine[] {
    const g = generic.trim().toLowerCase();
    const seen = new Set<string>();
    return this.meds
      .filter((m) => m.g === g)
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

  medicineById(id: string): CatalogMedicine | undefined {
    return this.meds.find((m) => m.id === id);
  }
}

const FORMS = ["tab", "cap", "syr", "susp", "drop", "inj", "cream", "oint", "inhal", "supp"];
function formOrder(form: string): number {
  const f = form.toLowerCase();
  const i = FORMS.findIndex((x) => f.startsWith(x) || f.includes(x));
  return i < 0 ? FORMS.length : i;
}
