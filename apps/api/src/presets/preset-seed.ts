/**
 * Loads the repo's preset dataset (`prisma/presets/*.json`) into the
 * database. Used by `prisma/seed.ts` on every container start, so it is cheap
 * when nothing changed and never undoes an admin's work:
 *
 * - It runs only when the dataset differs from the one seeded last (a hash
 *   kept in `org_settings` under `presets.seed`).
 * - It only inserts. A term or group that exists (same section, specialty and
 *   name) keeps its score, name and hidden state. One exception: a term of
 *   `top/` that a seed added earlier, and nobody changed since, takes its
 *   higher score.
 *
 * `prisma/presets/top/` holds what each specialty writes most, best first, so
 * the first suggestions fit the doctor. Written by hand (the format script
 * leaves it alone); the rest of the folder comes from `format-presets.ts`.
 *
 * More presets later: add them from the platform admin (Clinical presets →
 * Import), or re-run `scripts/format-presets.ts` and commit the new files.
 */

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { Prisma, type PrismaClient } from "@prisma/client";
import { isPack, isTestRow, mergeResults, parsePack, type ParseResult } from "./preset-parse";

export const SEED_SETTING_KEY = "presets.seed";
const CHUNK = 1000;
const TOP_DIR = "top";
/** Untouched since the seed wrote it: Prisma sets both times on create, a moment apart. */
export const untouched = (t: { createdAt: Date; updatedAt: Date }) => Math.abs(t.updatedAt.getTime() - t.createdAt.getTime()) < 5000;

export type PresetSeedResult =
  | { skipped: true; reason: string }
  | { skipped: false; files: number; terms: number; raised: number; groups: number; hash: string };

/** Pack files in a folder and its `top/`, sorted, with a hash over their bytes. */
export function readPackDir(dir: string): { files: { name: string; data: unknown }[]; hash: string } {
  const packs = (d: string) => (fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith(".json") && f !== "index.json").sort() : []);
  const names = [...packs(dir), ...packs(path.join(dir, TOP_DIR)).map((f) => `${TOP_DIR}/${f}`)];
  const hash = createHash("sha256");
  const files = names.map((name) => {
    const raw = fs.readFileSync(path.join(dir, name));
    hash.update(name).update(raw);
    return { name, data: JSON.parse(raw.toString("utf8")) as unknown };
  });
  return { files, hash: hash.digest("hex").slice(0, 16) };
}

export function parsePackFiles(files: { name: string; data: unknown }[]): ParseResult {
  return mergeResults(
    files.map((f) =>
      isPack(f.data) ? parsePack(f.data, `seed:${f.name}`) : { terms: [], groups: [], skipped: [{ source: f.name, reason: "not a preset pack" }] },
    ),
  );
}

export async function seedPresets(prisma: PrismaClient, dir: string, opts: { force?: boolean } = {}): Promise<PresetSeedResult> {
  if (!fs.existsSync(dir)) return { skipped: true, reason: `no preset folder at ${dir}` };
  const { files, hash } = readPackDir(dir);
  if (!files.length) return { skipped: true, reason: "no preset files" };

  const prev = await prisma.orgSetting.findUnique({ where: { key: SEED_SETTING_KEY } });
  if (!opts.force && (prev?.value as { hash?: string } | null)?.hash === hash) {
    return { skipped: true, reason: `dataset ${hash} already seeded` };
  }

  const parsed = parsePackFiles(files);
  let terms = 0;
  for (let i = 0; i < parsed.terms.length; i += CHUNK) {
    const res = await prisma.clinicalTerm.createMany({
      data: parsed.terms.slice(i, i + CHUNK).map((t) => ({
        section: t.section,
        specialty: t.specialty,
        label: t.label,
        labelKey: t.labelKey,
        labelBn: t.labelBn ?? null,
        code: t.code ?? null,
        subType: t.subType ?? null,
        meta: (t.meta as Prisma.InputJsonObject | undefined) ?? Prisma.JsonNull,
        score: t.score,
        source: t.source ?? "seed",
      })),
      skipDuplicates: true,
    });
    terms += res.count;
  }
  let raised = 0;
  const top = parsed.terms.filter((t) => t.source?.startsWith(`seed:${TOP_DIR}/`));
  for (let i = 0; i < top.length; i += CHUNK) {
    const chunk = top.slice(i, i + CHUNK);
    const want = new Map(chunk.map((t) => [`${t.section}|${t.specialty}|${t.labelKey}`, t.score]));
    const rows = await prisma.clinicalTerm.findMany({
      where: { OR: chunk.map((t) => ({ section: t.section, specialty: t.specialty, labelKey: t.labelKey })), isActive: true, source: { startsWith: "seed" } },
      select: { id: true, section: true, specialty: true, labelKey: true, score: true, createdAt: true, updatedAt: true },
    });
    for (const r of rows) {
      const score = want.get(`${r.section}|${r.specialty}|${r.labelKey}`) ?? 0;
      if (score <= r.score || !untouched(r)) continue;
      await prisma.clinicalTerm.update({ where: { id: r.id }, data: { score } });
      raised++;
    }
  }
  // Test rows an earlier dataset carried: hidden, so doctors' packs drop them.
  const suspects = await prisma.clinicalTerm.findMany({
    where: {
      isActive: true,
      source: { startsWith: "seed" },
      OR: [...["pnscns", "test investigation ", "টেস্ট "].map((s) => ({ labelKey: { startsWith: s } })), { labelKey: { contains: "demo " } }],
    },
    select: { id: true, label: true },
  });
  const testIds = suspects.filter((t) => isTestRow(t.label)).map((t) => t.id);
  if (testIds.length) await prisma.clinicalTerm.updateMany({ where: { id: { in: testIds } }, data: { isActive: false } });
  const groups = await prisma.presetGroup.createMany({
    data: parsed.groups.map((g) => ({
      section: g.section,
      specialty: g.specialty,
      name: g.name,
      nameKey: g.nameKey,
      items: g.items,
      score: g.score,
      source: g.source ?? "seed",
    })),
    skipDuplicates: true,
  });

  const value = { hash, files: files.length, terms, raised, groups: groups.count, at: new Date().toISOString() };
  await prisma.orgSetting.upsert({
    where: { key: SEED_SETTING_KEY },
    create: { key: SEED_SETTING_KEY, value },
    update: { value },
  });
  return { skipped: false, files: files.length, terms, raised, groups: groups.count, hash };
}
