import { BUILTIN_LABELS, pageSizeMm } from "./defaults";
import type { BodySection, PrintProfileConfig } from "./types";
import { convertLen, sidesMm } from "./units";

/** Printable width inside the margins and padding, in mm (what 100% means for widths). */
export function contentWidthMm(cfg: PrintProfileConfig): number {
  const [w, h] = pageSizeMm(cfg.page);
  const m = sidesMm(cfg.page.margin, w, h);
  const p = sidesMm(cfg.page.padding, w, h);
  return Math.max(10, w - m.left - m.right - p.left - p.right);
}

/** Width of a body column in mm, for % ↔ mm conversion inside sections. */
export function columnWidthMm(cfg: PrintProfileConfig, column: 0 | 1): number {
  const full = contentWidthMm(cfg);
  const b = cfg.body;
  if (b.columns === 1) return full;
  const left = b.split.u === "pct" ? (full * b.split.v) / 100 : convertLen(b.split.v, b.split.u, "mm", full);
  return Math.max(10, column === 0 ? left : full - left);
}

export function sectionKindLabel(s: BodySection): string {
  if (s.kind === "builtin" && s.builtin === "signature") return "Your signature, or a line to sign on";
  if (s.kind === "builtin") return s.builtin === "rx" ? "Medicines" : `From prescription: ${BUILTIN_LABELS[s.builtin]}`;
  if (s.kind === "list") return "Your list, filled on each prescription";
  return s.kind === "text" ? "Your fixed text" : "Blank space to write";
}
