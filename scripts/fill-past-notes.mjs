#!/usr/bin/env node
/**
 * Fills each doctor's notes and medicine remarks from their saved prescriptions,
 * so suggestions do not start empty. Prescriptions are only read.
 *
 *   node scripts/fill-past-notes.mjs            preview: counts only, writes nothing
 *   node scripts/fill-past-notes.mjs --list     preview with the texts (may hold clinical details)
 *   node scripts/fill-past-notes.mjs --apply    write
 *
 * Uses DATABASE_URL, else apps/api/.env. Needs Node 22.18+ (it runs the doctor
 * app's own TypeScript rules). Safe to run again: counts are only raised to what
 * the prescriptions show, and items a doctor removed stay removed.
 */
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { itemScore } from "../apps/web-doctor/src/doctorData/itemRules.ts";
import { pastNotes } from "../apps/web-doctor/src/doctorData/pastNotes.ts";

const args = new Set(process.argv.slice(2));
const unknown = [...args].filter((a) => !["--apply", "--list"].includes(a));
if (unknown.length) {
  console.error(`Unknown option: ${unknown.join(", ")}`);
  process.exit(1);
}
const apply = args.has("--apply");
const api = new URL("../apps/api/", import.meta.url);
if (!process.env.DATABASE_URL) process.loadEnvFile(fileURLToPath(new URL(".env", api)));
const { PrismaClient } = createRequire(new URL("package.json", api))("@prisma/client");
const prisma = new PrismaClient();

const MAX_ITEMS_PER_DOCTOR = 20_000; // apps/api/src/doctor-items/item-input.ts
const iso = (d) => d?.toISOString() ?? null;

async function fillDoctor(doctorId, totals) {
  // Only SIGNED: a corrected prescription's older versions are SUPERSEDED, so each visit counts once.
  const rows = await prisma.prescription.findMany({
    where: { doctorId, status: "SIGNED" },
    select: { content: true, signedAt: true, createdAt: true, patient: { select: { name: true, nameBn: true } } },
  });
  const readable = rows.filter((r) => r.content && typeof r.content === "object");
  totals.read += readable.length;
  totals.old += rows.length - readable.length;

  const saved = await prisma.doctorItem.findMany({ where: { doctorId } });
  const byKey = new Map(saved.map((s) => [`${s.kind}|${s.key}`, s]));
  const found = pastNotes(
    readable.map((r) => ({ content: r.content, at: iso(r.signedAt ?? r.createdAt), patient: r.patient })),
    saved.filter((s) => s.kind === "note" && !s.deletedAt),
  );

  let room = MAX_ITEMS_PER_DOCTOR - saved.length;
  for (const it of found) {
    const prev = byKey.get(`${it.kind}|${it.key}`);
    let what = "same";
    if (prev?.deletedAt) what = "removed";
    else if (!prev) what = room-- > 0 ? "added" : "full";
    else if (it.useCount > prev.useCount) what = "raised";
    totals[what]++;
    if (args.has("--list")) console.log(`  ${what.padEnd(8)} ${String(it.useCount).padStart(3)}x  ${it.key.split("|")[0]}  ${it.data.item ? `${it.data.item}: ` : ""}${it.data.label}`);
    if (!apply) continue;

    const uses = { useCount: it.useCount, score: it.score, scoreAt: new Date(it.scoreAt), lastUsedAt: new Date(it.lastUsedAt) };
    if (what === "added") {
      // skipDuplicates: the doctor may save the same note while this runs.
      await prisma.doctorItem.createMany({ data: [{ doctorId, kind: it.kind, key: it.key, data: it.data, clientUpdatedAt: new Date(it.updatedAt), ...uses }], skipDuplicates: true });
    } else if (what === "raised") {
      const now = Date.now();
      const higher = itemScore(it, now) > itemScore({ ...prev, scoreAt: iso(prev.scoreAt), lastUsedAt: iso(prev.lastUsedAt) }, now);
      if (!higher) {
        delete uses.score;
        delete uses.scoreAt;
      }
      if (prev.lastUsedAt > uses.lastUsedAt) delete uses.lastUsedAt;
      // Left alone if the doctor used or removed it meanwhile; a second run picks it up.
      await prisma.doctorItem.updateMany({ where: { id: prev.id, useCount: prev.useCount, deletedAt: null }, data: uses });
    }
  }
}

try {
  const db = new URL(process.env.DATABASE_URL);
  console.log(`Database ${db.pathname.slice(1)} on ${db.hostname} · ${apply ? "WRITING" : "preview, nothing is written"}`);
  const doctors = await prisma.prescription.groupBy({ by: ["doctorId"], where: { status: "SIGNED" } });
  const t = { read: 0, old: 0, added: 0, raised: 0, same: 0, removed: 0, full: 0 };
  for (const [i, d] of doctors.entries()) {
    if (args.has("--list")) console.log(`Doctor ${i + 1}`);
    await fillDoctor(d.doctorId, t);
  }
  console.log(`Doctors ${doctors.length} · prescriptions read ${t.read} · skipped (old format) ${t.old}`);
  console.log(`Notes and remarks: ${t.added} new · ${t.raised} raised · ${t.same} already right · ${t.removed} removed by the doctor, left out${t.full ? ` · ${t.full} over the limit` : ""}`);
  if (!apply) console.log("Run again with --apply to write.");
} finally {
  await prisma.$disconnect();
}
