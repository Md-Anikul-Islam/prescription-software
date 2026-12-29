/**
 * What may be kept as a patient's attachment, and how it is served. The type is
 * read from the bytes: what the browser says about a file is not trusted.
 */

export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

/** Kept and downloaded, but never opened inside the app. */
const DOWNLOAD_ONLY = new Set(["doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "txt", "csv", "rtf", "dcm", "heic", "heif", "tif", "tiff", "bmp", "zip", "mp4", "mov", "mp3", "m4a"]);

const EXT: Record<string, string> = { "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };

/** The type of the files the app can show, from their first bytes. */
export function sniff(b: Buffer): string | null {
  if (b.length < 12) return null;
  if (b.subarray(0, 1024).includes("%PDF-")) return "application/pdf";
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  if (/^GIF8[79]a$/.test(b.toString("latin1", 0, 6))) return "image/gif";
  return null;
}

/** The type and extension to store a file under, or null when it is not a kind we keep. */
export function acceptFile(name: string, bytes: Buffer): { mime: string; ext: string } | null {
  const mime = sniff(bytes);
  if (mime) return { mime, ext: EXT[mime] };
  const ext = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1].toLowerCase() ?? "";
  return DOWNLOAD_ONLY.has(ext) ? { mime: "application/octet-stream", ext } : null;
}

/** A file name safe to show and to send back in a header. Browsers send it as UTF-8 read as latin1. */
export function cleanFileName(raw: string): string {
  const utf8 = Buffer.from(raw, "latin1").toString("utf8");
  const name = /[^\u0000-\u00ff]/.test(raw) || utf8.includes("\ufffd") ? raw : utf8;
  return (name.split(/[\\/]/).pop() ?? "").replace(/[\u0000-\u001f\u007f"<>|:*?]/g, "").trim().slice(-160) || "file";
}
