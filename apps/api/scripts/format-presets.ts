/**
 * Turns raw preset folders into the repo's preset dataset: one clean JSON
 * file per specialty in `prisma/presets/`, which `prisma/seed.ts` loads.
 *
 *   npx ts-node --transpile-only scripts/format-presets.ts <raw folder> [out folder]
 *
 * <raw folder> is searched for every `preset/` folder below it (for example
 * preset_data/s3_prod/preset and preset_data/local/preset). Layouts read:
 *
 *   preset/<specialty>/<section folder>/<timestamp>.json   terms
 *   preset/<specialty>/advice_groups.json                  advice groups
 *   preset/<specialty>/<list>.json                         specialty sheet lists
 *   preset/medicines/…                                     skipped (medicine import)
 *
 * A section folder often holds several timestamped files. They are updates
 * that add to each other, not full copies, so all are merged: every label
 * is kept once, with its highest score.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { mergeResults, parseFile, PACK_FORMAT, SECTION_LABELS, targetFromPath, toPacks, type ParseResult } from "../src/presets/preset-parse";

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith(".json")) out.push(p);
  }
  return out;
}

/** "e.n.t" → "e-n-t", "pediatrics surgery" → "pediatrics-surgery". */
const slug = (s: string) => s.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "general";

function main() {
  const src = process.argv[2];
  const out = path.resolve(process.argv[3] ?? path.join(__dirname, "../prisma/presets"));
  if (!src) {
    console.error("Usage: format-presets.ts <raw preset folder> [out folder]");
    process.exit(1);
  }
  const files = walk(path.resolve(src)).filter((f) => f.split(path.sep).includes("preset"));
  const results: ParseResult[] = [];
  const bad: string[] = [];
  for (const file of files) {
    const rel = file.slice(file.lastIndexOf(`${path.sep}preset${path.sep}`) + 1);
    const target = targetFromPath(rel);
    if (target.kind === "skip") continue;
    try {
      results.push(parseFile(JSON.parse(fs.readFileSync(file, "utf8")), target, rel));
    } catch (e) {
      bad.push(`${rel}: ${e instanceof Error ? e.message : e}`);
    }
  }
  const merged = mergeResults(results);
  const packs = toPacks(merged);

  fs.mkdirSync(out, { recursive: true });
  for (const f of fs.readdirSync(out)) if (f.endsWith(".json")) fs.unlinkSync(path.join(out, f));
  const index: Record<string, unknown>[] = [];
  for (const p of packs) {
    const name = `${slug(p.specialty)}.json`;
    // One term per line: readable, and a diff shows exactly what changed.
    const sections = Object.entries(p.terms).map(
      ([s, list]) => `    ${JSON.stringify(s)}: [\n${list!.map((t) => `      ${JSON.stringify(t)}`).join(",\n")}\n    ]`,
    );
    const groups = p.groups.map((g) => `    ${JSON.stringify(g)}`);
    const body = [
      "{",
      `  "format": ${JSON.stringify(PACK_FORMAT)},`,
      `  "specialty": ${JSON.stringify(p.specialty)},`,
      `  "terms": {\n${sections.join(",\n")}\n  },`,
      `  "groups": [${groups.length ? `\n${groups.join(",\n")}\n  ` : ""}]`,
      "}",
      "",
    ].join("\n");
    JSON.parse(body); // fail here, not in the seed
    fs.writeFileSync(path.join(out, name), body);
    const counts = Object.fromEntries(Object.entries(p.terms).map(([s, l]) => [s, l!.length]));
    index.push({ file: name, specialty: p.specialty, terms: counts, groups: p.groups.length });
  }
  fs.writeFileSync(
    path.join(out, "index.json"),
    `${JSON.stringify({ format: PACK_FORMAT, sections: SECTION_LABELS, specialties: index }, null, 2)}\n`,
  );

  const total = packs.reduce((n, p) => n + Object.values(p.terms).reduce((m, l) => m + l!.length, 0), 0);
  console.log(`Read ${files.length} files → ${packs.length} specialties, ${total} terms, ${merged.groups.length} groups → ${out}`);
  if (bad.length) console.warn(`Unreadable files (${bad.length}):\n  ${bad.join("\n  ")}`);
}

main();
