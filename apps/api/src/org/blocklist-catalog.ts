/** The catalogue grouped into blocklist choices, kept in memory for a few minutes. */

import type { PrismaClient } from "@prisma/client";
import { brandIndexKey, companyName, genericParts, makeBlocker, type BlockRule } from "./blocklist";

export type BlockChoice = BlockRule & {
  /** Catalogue entries it blocks. */
  count: number;
  generic?: string;
  company?: string;
  forms?: string[];
};

type Group = { brand: string; generic: string; company: string | null; rows: number; forms: string[]; rank: number };
type Entry = { choice: BlockChoice; key: string; rank: number };

const FRESH_MS = 10 * 60_000;
/** Controlled medicines offered before anything is typed. */
const OFTEN_RESTRICTED = ["tramadol", "codeine", "tapentadol", "diazepam", "alprazolam", "midazolam", "ketamine", "pregabalin"];

export class BlockCatalog {
  private generics: Entry[];
  private companies: Entry[];
  private brands: Entry[];
  /** Entries per rule, so counting a choice does not read the whole catalogue. */
  private byGeneric = new Map<string, number>();
  private byCompany = new Map<string, number>();

  constructor(private readonly groups: Group[]) {
    const generics = new Map<string, Entry>();
    const companies = new Map<string, Entry>();
    const brands = new Map<string, Entry>();
    const add = (map: Map<string, Entry>, choice: Omit<BlockChoice, "count">, g: Group) => {
      const key = choice.value.toLowerCase();
      let e = map.get(key);
      if (!e) map.set(key, (e = { choice: { ...choice, count: 0 }, key, rank: g.rank }));
      e.choice.count += g.rows;
      e.rank = Math.min(e.rank, g.rank);
      if (choice.forms) for (const f of g.forms) if (f && e.choice.forms!.length < 4 && !e.choice.forms!.includes(f)) e.choice.forms!.push(f);
      return e;
    };
    const parts = new Map<string, string[]>();
    // Largest first, so a brand is described by its most common generic.
    for (const g of [...groups].sort((a, b) => b.rows - a.rows)) {
      let list = parts.get(g.generic);
      if (!list) parts.set(g.generic, (list = genericParts(g.generic)));
      for (const p of list) add(generics, { kind: "generic", value: p }, g);
      if (list.length > 1 && list.length <= 3) {
        const combo = list.join(" + ");
        if (combo.length <= 120) add(generics, { kind: "generic", value: combo }, g);
      }
      const company = g.company ? companyName(g.company) : "";
      if (company) add(companies, { kind: "company", value: company }, g);
      add(brands, { kind: "brand", value: g.brand.trim(), generic: list.join(" + ") || g.generic, company, forms: [] }, g);
      this.byGeneric.set(g.generic, (this.byGeneric.get(g.generic) ?? 0) + g.rows);
      if (g.company) this.byCompany.set(g.company, (this.byCompany.get(g.company) ?? 0) + g.rows);
    }
    const sorted = (m: Map<string, Entry>) => [...m.values()].sort((a, b) => b.choice.count - a.choice.count || a.rank - b.rank || a.key.localeCompare(b.key));
    this.generics = sorted(generics);
    this.companies = sorted(companies);
    this.brands = sorted(brands);
    this.brands.sort((a, b) => a.rank - b.rank || a.key.localeCompare(b.key));
  }

  /** How many entries a generic or company choice really blocks, with the same matching as search. */
  private exact(c: BlockChoice): BlockChoice {
    if (c.kind !== "generic" && c.kind !== "company") return c;
    const b = makeBlocker([c]);
    let count = 0;
    for (const [v, n] of c.kind === "generic" ? this.byGeneric : this.byCompany) {
      if (c.kind === "generic" ? b.blocksGeneric(v) : b.blocks({ company: v })) count += n;
    }
    return { ...c, count };
  }

  /** Suggestions for an empty box, or the choices matching `q`. */
  choices(q: string): { generics: BlockChoice[]; brands: BlockChoice[]; companies: BlockChoice[] } {
    const needle = q.trim().toLowerCase().replace(/\s+/g, " ");
    if (!needle) {
      const common = OFTEN_RESTRICTED.flatMap((n) => this.generics.filter((e) => e.key === n));
      return { generics: (common.length ? common : this.generics.slice(0, 8)).map((e) => this.exact(e.choice)), brands: [], companies: [] };
    }
    const find = (list: Entry[], n: number) => {
      const tiers: Entry[][] = [[], [], [], []];
      for (const e of list) {
        const i = e.key.indexOf(needle);
        if (i < 0) continue;
        tiers[e.key === needle ? 0 : i === 0 ? 1 : /[\s+\-/]/.test(e.key[i - 1]) ? 2 : 3].push(e);
      }
      const leading = [...tiers[0], ...tiers[1], ...tiers[2]];
      return (leading.length || needle.length < 4 ? leading : tiers[3]).slice(0, n).map((e) => this.exact(e.choice));
    };
    const generics = find(this.generics, 6);
    const brands = find(this.brands, 20);
    // A generic's name also lists its leading brands.
    const top = generics.find((g) => !g.value.includes("+"));
    if (top && brands.length < 12) {
      const have = new Set(brands.map((b) => b.value));
      const b = makeBlocker([top]);
      for (const e of this.brands) {
        if (brands.length >= 12) break;
        if (!have.has(e.choice.value) && b.blocksGeneric(e.choice.generic || "")) brands.push(e.choice);
      }
    }
    return { generics, brands, companies: find(this.companies, 4) };
  }

  /** Brand names every entry of which is blocked, for medicines known only by name. */
  blockedBrands(rules: BlockRule[]): string[] {
    const others = rules.filter((r) => r.kind !== "brand");
    if (!others.length) return [];
    const b = makeBlocker(others);
    const all = new Map<string, boolean>();
    for (const g of this.groups) {
      const k = brandIndexKey(g.brand);
      if (all.get(k) !== false) all.set(k, b.blocks(g));
    }
    return [...all].filter(([, hit]) => hit).map(([k]) => k).slice(0, 8000);
  }
}

let held: { at: number; catalog: Promise<BlockCatalog>; brands: Map<string, string[]> } | null = null;

async function load(prisma: Pick<PrismaClient, "$queryRaw">): Promise<BlockCatalog> {
  const rows = await prisma.$queryRaw<Group[]>`
    SELECT brand, generic, company, COUNT(*)::int AS rows, MIN(search_rank - boost_score)::int AS rank,
      ARRAY_REMOVE(ARRAY_AGG(DISTINCT NULLIF(TRIM(COALESCE(form, '') || ' ' || COALESCE(strength, '')), '')), NULL) AS forms
    FROM medicines WHERE is_active GROUP BY brand, generic, company`;
  return new BlockCatalog(rows);
}

function current(prisma: Pick<PrismaClient, "$queryRaw">) {
  if (!held || Date.now() - held.at > FRESH_MS) {
    const mine = { at: Date.now(), catalog: load(prisma), brands: new Map<string, string[]>() };
    mine.catalog.catch(() => {
      if (held === mine) held = null;
    });
    held = mine;
  }
  return held;
}

export const blockCatalog = (prisma: Pick<PrismaClient, "$queryRaw">) => current(prisma).catalog;

export async function blockedBrands(prisma: Pick<PrismaClient, "$queryRaw">, rules: BlockRule[]): Promise<string[]> {
  if (!rules.some((r) => r.kind !== "brand")) return [];
  const h = current(prisma);
  const key = JSON.stringify(rules);
  let list = h.brands.get(key);
  if (!list) {
    list = (await h.catalog).blockedBrands(rules);
    h.brands.clear();
    h.brands.set(key, list);
  }
  return list;
}
