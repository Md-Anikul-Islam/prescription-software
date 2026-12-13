import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

export type SponsorImageMeta = {
  filename: string;
  mime: string;
  originalName: string;
  size: number;
  sha256: string;
};

const META_FILE = "current.json";

/** Allowed MIME types — stored and served as original bytes (no re-encode). */
const ALLOWED = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
  "image/svg+xml",
]);

/**
 * Spotlight creatives live on disk only (never as a DB blob).
 * Default: apps/api/uploads/sponsor — override with SPONSOR_UPLOAD_DIR.
 * Doctor desktop + web load the same file via GET /org/sponsor-image.
 */
function uploadRoot(): string {
  const fromEnv = String(process.env.SPONSOR_UPLOAD_DIR || "").trim();
  if (fromEnv) return fromEnv;
  return join(process.cwd(), "uploads", "sponsor");
}

function ensureRoot() {
  const root = uploadRoot();
  mkdirSync(root, { recursive: true });
  return root;
}

function extFor(mime: string, originalName: string): string {
  const fromName = (originalName.match(/\.[a-z0-9]+$/i) || [])[0];
  if (fromName && fromName.length <= 8) return fromName.toLowerCase();
  switch (mime) {
    case "image/png":
      return ".png";
    case "image/jpeg":
    case "image/jpg":
      return ".jpg";
    case "image/webp":
      return ".webp";
    case "image/gif":
      return ".gif";
    case "image/svg+xml":
      return ".svg";
    default:
      return ".bin";
  }
}

export function isAllowedSponsorMime(mime: string): boolean {
  return ALLOWED.has(String(mime || "").toLowerCase());
}

export function readSponsorImageMeta(): SponsorImageMeta | null {
  const root = uploadRoot();
  const metaPath = join(root, META_FILE);
  if (!existsSync(metaPath)) return null;
  try {
    const raw = JSON.parse(readFileSync(metaPath, "utf8")) as SponsorImageMeta;
    if (!raw?.filename) return null;
    if (!existsSync(join(root, raw.filename))) return null;
    return raw;
  } catch {
    return null;
  }
}

export function readSponsorImageBytes(): { meta: SponsorImageMeta; buffer: Buffer } | null {
  const meta = readSponsorImageMeta();
  if (!meta) return null;
  const buffer = readFileSync(join(uploadRoot(), meta.filename));
  return { meta, buffer };
}

/** Public path doctors load — derived from disk file, not a DB blob. */
export function publicSponsorImagePath(): string {
  const meta = readSponsorImageMeta();
  if (!meta) return "";
  return `/org/sponsor-image?v=${meta.sha256}`;
}

/** Remove spotlight file + meta so admin preview shows empty (no broken icon). */
export function clearSponsorImage(): boolean {
  const root = uploadRoot();
  if (!existsSync(root)) return false;
  let cleared = false;
  for (const name of readdirSync(root)) {
    if (name !== META_FILE && !name.startsWith("spotlight-")) continue;
    try {
      unlinkSync(join(root, name));
      cleared = true;
    } catch {
      /* ignore */
    }
  }
  return cleared;
}

/** Absolute folder where original spotlight bytes live. */
export function sponsorUploadRoot(): string {
  return uploadRoot();
}

/**
 * Persist the uploaded file exactly as received (no resize / recompress).
 * Returns the public org path doctors load in <img src>.
 */
export function saveSponsorImageOriginal(file: {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
  size: number;
}): { publicPath: string; meta: SponsorImageMeta } {
  const mime = String(file.mimetype || "").toLowerCase();
  if (!isAllowedSponsorMime(mime)) {
    throw new Error("Unsupported image type. Use PNG, JPEG, WebP, GIF, or SVG.");
  }
  if (!file.buffer?.length) {
    throw new Error("Empty image file");
  }
  // ~8 MB cap — original bytes only
  if (file.buffer.length > 8 * 1024 * 1024) {
    throw new Error("Image is too large (max 8 MB)");
  }

  const root = ensureRoot();
  const sha256 = createHash("sha256").update(file.buffer).digest("hex").slice(0, 20);
  const ext = extFor(mime, file.originalname || "");
  const filename = `spotlight-${sha256}${ext}`;
  const abs = join(root, filename);

  // Exact bytes — never pass through an image encoder.
  writeFileSync(abs, file.buffer);

  const meta: SponsorImageMeta = {
    filename,
    mime,
    originalName: String(file.originalname || filename).slice(0, 200),
    size: file.buffer.length,
    sha256,
  };
  writeFileSync(join(root, META_FILE), JSON.stringify(meta, null, 2), "utf8");

  // Remove older spotlight-* files except the current one.
  for (const name of readdirSync(root)) {
    if (name === META_FILE || name === filename) continue;
    if (!name.startsWith("spotlight-")) continue;
    try {
      unlinkSync(join(root, name));
    } catch {
      /* ignore */
    }
  }

  return {
    publicPath: `/org/sponsor-image?v=${sha256}`,
    meta,
  };
}
