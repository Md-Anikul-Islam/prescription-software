import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type { DgdaMedicineRow } from "./dgda-loader";

/**
 * Official DGDA Allopathic register (linked from dgda.gov.bd national portal).
 * Public CSV export — no API key. Source of truth for new registrations.
 */
export const DGDA_OFFICIAL_BASE =
  process.env.DGDA_REGISTER_BASE?.trim() ||
  "http://180.211.137.202:9310/Allopathic";

export const DGDA_OFFICIAL_EXPORT_URL =
  process.env.DGDA_REGISTER_EXPORT_URL?.trim() ||
  `${DGDA_OFFICIAL_BASE.replace(/\/$/, "")}/Medicine_Information_Ajax.php?action=export`;

export const DGDA_OFFICIAL_LIST_URL =
  process.env.DGDA_REGISTER_LIST_URL?.trim() ||
  `${DGDA_OFFICIAL_BASE.replace(/\/$/, "")}/Medicine_Information_Ajax.php?action=list`;

function cacheDir(): string {
  const fromEnv = process.env.DGDA_CACHE_DIR?.trim();
  if (fromEnv) return fromEnv;
  return path.join(process.cwd(), "uploads", "dgda");
}

function ensureCacheDir(): string {
  const dir = cacheDir();
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Minimal RFC4180 CSV parse (quoted fields, commas, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let i = 0;
  let inQuotes = false;
  const s = text.replace(/^\uFEFF/, "");
  while (i < s.length) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      i += 1;
      continue;
    }
    if (ch === ",") {
      row.push(field);
      field = "";
      i += 1;
      continue;
    }
    if (ch === "\r") {
      i += 1;
      continue;
    }
    if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i += 1;
      continue;
    }
    field += ch;
    i += 1;
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => String(c || "").trim()));
}

function clean(v: unknown): string {
  return String(v ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function makeExternalId(dar: string, index: number): string {
  if (dar) {
    const safe = dar.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
    return `DGDA-${safe}`;
  }
  return `DGDA-ALLO-${index}`;
}

/** Split "Paracetamol 500 mg" → generic + strength when possible. */
export function splitGenericStrength(value: string): { generic: string; strength: string | null } {
  const text = clean(value);
  if (!text) return { generic: "", strength: null };
  const match = text.match(
    /^(.*?)\s*[\(\-]?\s*(\d[\d\./]*\s*(?:mg|mcg|g|ml|%|iu|units?)(?:\s*\/\s*[\d\./]+\s*(?:mg|mcg|g|ml))?)\s*[\)]?\s*$/i
  );
  if (match) {
    return { generic: clean(match[1]), strength: clean(match[2]) || null };
  }
  return { generic: text, strength: null };
}

export function mapOfficialCsvRows(csvText: string): DgdaMedicineRow[] {
  const table = parseCsv(csvText);
  if (table.length < 2) return [];
  const header = table[0].map((h) => clean(h).toLowerCase());
  const col = (names: string[]) => {
    for (const n of names) {
      const i = header.indexOf(n);
      if (i >= 0) return i;
    }
    return -1;
  };
  const iCompany = col(["company", "name of the pharmaceutical", "manufacturer"]);
  const iBrand = col(["trade name", "brand name", "brand"]);
  const iGeneric = col([
    "generic name with strength",
    "generice name with strength",
    "generic name",
    "generic",
  ]);
  const iForm = col(["dosage form", "dosage from", "form"]);
  const iDar = col(["dar no", "dar", "dar number"]);

  const out: DgdaMedicineRow[] = [];
  const seen = new Set<string>();
  for (let r = 1; r < table.length; r++) {
    const row = table[r];
    const brand = iBrand >= 0 ? clean(row[iBrand]) : "";
    const company = iCompany >= 0 ? clean(row[iCompany]) : "";
    const genericRaw = iGeneric >= 0 ? clean(row[iGeneric]) : "";
    const form = iForm >= 0 ? clean(row[iForm]) : "";
    const dar = iDar >= 0 ? clean(row[iDar]) : "";
    if (!brand && !genericRaw) continue;
    const { generic, strength } = splitGenericStrength(genericRaw);
    let externalId = makeExternalId(dar, r);
    if (seen.has(externalId)) externalId = `${externalId}-${r}`;
    seen.add(externalId);
    out.push({
      externalId,
      brand: brand || generic,
      generic: generic || brand,
      strength,
      form: form || null,
      company: company || null,
      dar: dar || null,
      system: "Allopathic",
      useFor: "Human",
      priceBdt: null,
    });
  }
  return out;
}

export type DgdaFetchResult = {
  source: "official";
  url: string;
  fetchedAt: string;
  bytes: number;
  sha256: string;
  cacheFile: string;
  recordsTotalHint: number | null;
  rows: DgdaMedicineRow[];
};

/** HEAD/list probe — cheap health check of the official register. */
export async function probeOfficialRegister(): Promise<{
  ok: boolean;
  recordsTotal: number | null;
  exportUrl: string;
  error?: string;
}> {
  try {
    const url = `${DGDA_OFFICIAL_LIST_URL}${DGDA_OFFICIAL_LIST_URL.includes("?") ? "&" : "?"}draw=1&start=0&length=1`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(30_000),
      headers: { Accept: "application/json,text/plain,*/*" },
    });
    if (!res.ok) {
      return {
        ok: false,
        recordsTotal: null,
        exportUrl: DGDA_OFFICIAL_EXPORT_URL,
        error: `list HTTP ${res.status}`,
      };
    }
    const body = (await res.json()) as { recordsTotal?: number };
    return {
      ok: true,
      recordsTotal: Number(body.recordsTotal) || null,
      exportUrl: DGDA_OFFICIAL_EXPORT_URL,
    };
  } catch (err) {
    return {
      ok: false,
      recordsTotal: null,
      exportUrl: DGDA_OFFICIAL_EXPORT_URL,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Download the official Allopathic CSV export and map to formulary rows.
 * Caches the raw CSV under uploads/dgda for audit / offline re-sync.
 */
export async function fetchOfficialDgdaExport(): Promise<DgdaFetchResult> {
  const res = await fetch(DGDA_OFFICIAL_EXPORT_URL, {
    signal: AbortSignal.timeout(180_000),
    headers: {
      Accept: "text/csv,application/octet-stream,*/*",
      "User-Agent": "ClinicalOS-DGDA-Sync/1.0 (+local clinic)",
    },
  });
  if (!res.ok) {
    throw new Error(`DGDA export HTTP ${res.status} from ${DGDA_OFFICIAL_EXPORT_URL}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 200) {
    throw new Error("DGDA export was empty or truncated");
  }
  const text = buf.toString("utf8");
  if (!/trade name|dar/i.test(text.slice(0, 500))) {
    throw new Error("DGDA export did not look like the medicine CSV (unexpected header)");
  }
  const sha256 = createHash("sha256").update(buf).digest("hex");
  const dir = ensureCacheDir();
  const cacheFile = path.join(dir, `allopathic-export-${sha256.slice(0, 12)}.csv`);
  fs.writeFileSync(cacheFile, buf);
  fs.writeFileSync(
    path.join(dir, "last-export.json"),
    JSON.stringify(
      {
        fetchedAt: new Date().toISOString(),
        url: DGDA_OFFICIAL_EXPORT_URL,
        bytes: buf.length,
        sha256,
        cacheFile,
      },
      null,
      2
    ),
    "utf8"
  );

  let recordsTotalHint: number | null = null;
  try {
    const probe = await probeOfficialRegister();
    recordsTotalHint = probe.recordsTotal;
  } catch {
    /* optional */
  }

  const rows = mapOfficialCsvRows(text);
  return {
    source: "official",
    url: DGDA_OFFICIAL_EXPORT_URL,
    fetchedAt: new Date().toISOString(),
    bytes: buf.length,
    sha256,
    cacheFile,
    recordsTotalHint,
    rows,
  };
}
