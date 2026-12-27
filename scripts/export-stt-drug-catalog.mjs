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
  select: { brand: true, generic: true, boostScore: true, system: true, company: true },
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

// Medicine-search interpreter: human allopathic names only, with a rough
// popularity weight so a misheard word lands on a commonly prescribed product.
const MAJOR_COMPANIES =
  /square|incepta|beximco|renata|acme|advanced chemical|eskayef|healthcare pharma|aristopharma|opsonin|popular pharma|drug international|beacon|general pharma|ibn sina|radiant|unimed|novartis|sanofi|glaxo|sun pharma|nabiqasim|orion|jayson|delta pharma|biopharma|ziska|navana|pacific|kemiko|silva|everest|kumudini|albion|asiatic|techno drugs/i;
const VET = /\bvet\b|veterinar|poultry|\bbulk\b|pellets/i;
const FORM_TAIL =
  /\s+(?:tablet|tablets|tab|capsule|capsules|cap|syrup|suspension|injection|inj|infusion|iv|im|im\/iv|iv\/im|drops?|cream|ointment|gel|solution|powder|inhaler|sachet|suppository|lotion|spray|eye|ear|oral|paediatric|pediatric|paed|chewable|effervescent)\b.*$/i;

function brandStem(raw) {
  let b = String(raw || "").replace(/\(.*?\)/g, " ").replace(/\s+/g, " ").trim();
  if (!b || VET.test(b) || !/^[A-Za-z]/.test(b) || /^water\b/i.test(b)) return null;
  b = b.replace(FORM_TAIL, "");
  // "Cef-3" keeps its digit; "Seclo 20" / "Maxpro-40" lose the strength.
  const cut = b.replace(/[\s-]+\d+(?:[.,/]\d+)*\s*(?:mg|mcg|gm|g|ml|iu|%)?.*$/i, "");
  if (cut.length >= 3 && !/^[A-Za-z]{1,3}$/.test(cut)) b = cut;
  b = b.replace(/[\s\-/+,.:]+$/, "").trim();
  if (b.length < 3 || b.length > 28 || /[%/]/.test(b)) return null;
  if (b.split(" ").length > 3) return null;
  return b;
}

function genericStem(raw) {
  const head = String(raw || "").split(/[+,(/]/)[0].replace(/\s+\d.*$/, "").trim();
  if (head.length < 4 || !/^[A-Za-z]/.test(head)) return null;
  const words = head.split(/\s+/);
  // "Losartan Potassium" → "Losartan"; keep two words when the first is generic filler.
  const filler = /^(sodium|calcium|potassium|ferrous|vitamin|zinc|magnesium|oral|iron|folic|ascorbic|tranexamic|fusidic|ursodeoxycholic|valproic|mefenamic|alpha|beta|l|d)$/i;
  const name = filler.test(words[0]) ? words.slice(0, 2).join(" ") : words[0];
  if (name.length < 4 || name.length > 28) return null;
  return name.charAt(0).toUpperCase() + name.slice(1).toLowerCase();
}

const medBrands = new Map();
const medGenerics = new Map();
for (const r of rows) {
  const system = r.system || "Allopathic";
  if (system !== "Allopathic" && system !== "Herbal") continue;
  const major = MAJOR_COMPANIES.test(r.company || "") ? 1 : 0;
  const b = brandStem(r.brand);
  if (b) {
    const key = b.toLowerCase().replace(/[^a-z0-9]/g, "");
    const cur = medBrands.get(key) || { name: b, weight: 0, rows: 0 };
    cur.rows += 1;
    cur.major = Math.max(cur.major || 0, major);
    cur.boost = Math.max(cur.boost || 0, Number(r.boostScore) || 0);
    cur.weight = Math.min(cur.rows, 10) + cur.major * 10 + Math.min(50, cur.boost / 10);
    if (b.length < cur.name.length) cur.name = b;
    medBrands.set(key, cur);
  }
  const g = genericStem(r.generic);
  if (g) {
    const key = g.toLowerCase().replace(/[^a-z0-9]/g, "");
    const cur = medGenerics.get(key) || { name: g, weight: 0 };
    cur.weight += 1;
    medGenerics.set(key, cur);
  }
}
// "Diamicron MR" is also spoken as just "Diamicron".
for (const cur of [...medBrands.values()]) {
  const head = cur.name.split(" ")[0];
  const key = head.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (head !== cur.name && key.length >= 5 && /^[A-Za-z]+$/.test(head) && !medBrands.has(key)) {
    medBrands.set(key, { name: head, weight: cur.weight });
  }
}
const ranked = (m) =>
  [...m.values()].sort((a, b) => b.weight - a.weight).map((x) => [x.name, Math.round(x.weight)]);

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
  medicineBrands: ranked(medBrands),
  medicineGenerics: ranked(medGenerics),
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
