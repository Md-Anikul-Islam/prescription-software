import assert from "node:assert/strict";
import * as path from "node:path";
import { describe, it } from "node:test";
import type { PrismaClient } from "@prisma/client";
import { isTestRow } from "./preset-parse";
import { parsePackFiles, readPackDir, seedPresets, untouched } from "./preset-seed";

const dir = path.join(__dirname, "../../prisma/presets");

describe("preset seed", () => {
  it("knows test rows from real ones", () => {
    for (const s of ["PNSCNS", "Demo Phy 1", "টেস্ট 22222", "Photophobia demo 101", "Test Investigation 03"]) assert.equal(isTestRow(s), true, s);
    for (const s of ["টেস্ট রিপোট নিয়ে আসবেন", "RA test", "Democratic", "Phalen Test"]) assert.equal(isTestRow(s), false, s);
  });

  it("reads the base packs and what each specialty writes most, without mistakes", () => {
    const { files } = readPackDir(dir);
    assert.ok(files.some((f) => f.name === "dentistry.json") && files.some((f) => f.name === "top/dentistry.json"));
    assert.deepEqual(parsePackFiles(files).skipped, []);
    // A term in both folders keeps the higher score, and says it came from top/.
    const top = files.filter((f) => f.name.startsWith("top/"));
    const kept = parsePackFiles(files).terms.filter((t) => t.source?.startsWith("seed:top/"));
    assert.equal(kept.length, parsePackFiles(top).terms.length);
  });

  it("raises only the terms nobody changed since the seed", async () => {
    const at = new Date("2026-12-01T00:00:00Z");
    const later = new Date("2026-12-05T00:00:00Z");
    assert.equal(untouched({ createdAt: at, updatedAt: at }), true);
    assert.equal(untouched({ createdAt: at, updatedAt: later }), false);

    const top = parsePackFiles(readPackDir(dir).files).terms.filter((t) => t.source?.startsWith("seed:top/")).slice(0, 2);
    const rows = top.map((t, i) => ({ id: `t${i}`, section: t.section, specialty: t.specialty, labelKey: t.labelKey, score: 0, createdAt: at, updatedAt: i ? later : at }));
    const raised: string[] = [];
    let first = true;
    const prisma = {
      orgSetting: { findUnique: async () => null, upsert: async () => null },
      presetGroup: { createMany: async () => ({ count: 0 }) },
      clinicalTerm: {
        createMany: async () => ({ count: 0 }),
        findMany: async () => (first ? ((first = false), rows) : []),
        updateMany: async () => ({ count: 0 }),
        update: async (a: { where: { id: string } }) => raised.push(a.where.id),
      },
    } as unknown as PrismaClient;
    const out = await seedPresets(prisma, dir);
    assert.deepEqual(raised, ["t0"]);
    assert.equal(!out.skipped && out.raised, 1);
  });
});
