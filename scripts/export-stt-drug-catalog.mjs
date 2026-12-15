/**
 * Export active formulary brands/generics into the local STT drug catalog.
 * Used by apps/desktop/stt-sidecar/clinical_lexicon.py for spoken-name catch-up.
 *
 * Usage (from repo root, API .env loaded via Prisma):
 *   node scripts/export-stt-drug-catalog.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const apiDir = path.join(root, "apps", "api");
const outPath = path.join(
  root,
  "apps",
  "desktop",
  "stt-sidecar",
  "data",
  "drug_catalog.json"
);

// Load apps/api/.env into process.env without printing secrets.
function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    if (process.env[m[1]] == null) process.env[m[1]] = v;
  }
}

loadEnvFile(path.join(apiDir, ".env"));

const require = createRequire(path.join(apiDir, "package.json"));
const { PrismaClient } = require("@prisma/client");

function usableBrand(raw) {
  const b = String(raw || "").trim();
  if (b.length < 2 || b.length > 48) return null;
  // Skip IV fluids / numeric junk that never helps Mic catch-up.
  if (/^\d/.test(b)) return null;
  if (/%/.test(b)) return null;
  if (/saline|sodium chloride|nacl/i.test(b)) return null;
  if (!/^[A-Za-z]/.test(b)) return null;
  const letters = (b.match(/[A-Za-z]/g) || []).length;
  if (letters < 2) return null;
  return b;
}

function usableGeneric(raw) {
  const g = String(raw || "").trim();
  if (!g) return null;
  const head = g.split(/[+,(]/)[0].trim();
  if (head.length < 3 || head.length > 48) return null;
  if (!/^[A-Za-z]/.test(head)) return null;
  if (/^\d/.test(head)) return null;
  return head;
}

const prisma = new PrismaClient();

const rows = await prisma.medicine.findMany({
  where: { isActive: true },
  select: { brand: true, generic: true, boostScore: true },
});

/** @type {Map<string, { name: string, boost: number, count: number }>} */
const brands = new Map();
/** @type {Map<string, number>} */
const generics = new Map();

for (const r of rows) {
  const b = usableBrand(r.brand);
  if (b) {
    const key = b.toLowerCase();
    const cur = brands.get(key);
    const boost = Number(r.boostScore) || 0;
    if (!cur) brands.set(key, { name: b, boost, count: 1 });
    else {
      cur.boost = Math.max(cur.boost, boost);
      cur.count += 1;
      // Prefer Title Case-ish / shorter display when boost ties.
      if (b.length < cur.name.length) cur.name = b;
    }
  }
  const g = usableGeneric(r.generic);
  if (g) {
    const key = g.toLowerCase();
    generics.set(key, Math.max(generics.get(key) || 0, Number(r.boostScore) || 0));
  }
}

const brandList = [...brands.values()].sort(
  (a, b) => b.boost - a.boost || b.count - a.count || a.name.localeCompare(b.name)
);
const genericList = [...generics.entries()]
  .map(([k, boost]) => {
    // Restore a simple display form from key
    const name = k.replace(/\b\w/g, (c) => c.toUpperCase());
    return { name, boost };
  })
  .sort((a, b) => b.boost - a.boost || a.name.localeCompare(b.name));

const payload = {
  generatedAt: new Date().toISOString(),
  source: "medicines (isActive=true)",
  medicineRows: rows.length,
  brands: brandList.map((b) => b.name),
  brandMeta: brandList.slice(0, 500).map((b) => ({
    name: b.name,
    boost: b.boost,
    count: b.count,
  })),
  generics: genericList.map((g) => g.name),
  notes:
    "STT catch-up catalog — not a fine-tune. Whisper hotwords use top brands; fuzzy repair uses full brand+generic lists.",
};

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(payload), "utf8");

console.log(
  JSON.stringify(
    {
      out: path.relative(root, outPath).replace(/\\/g, "/"),
      medicineRows: rows.length,
      brands: brandList.length,
      generics: genericList.length,
      topBrands: brandList.slice(0, 12).map((b) => b.name),
      bytes: fs.statSync(outPath).size,
    },
    null,
    2
  )
);

await prisma.$disconnect();
