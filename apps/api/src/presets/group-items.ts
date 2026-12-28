import { BadRequestException } from "@nestjs/common";
import type { GroupItem } from "./preset-parse";

/** Sections a whole-prescription template line can fill. */
export const TEMPLATE_SECTIONS = ["cc", "hx", "oe", "inv", "dx", "rx", "physio", "diet", "plan", "adv", "fu"] as const;

const t = (v: unknown) => String(v ?? "").trim();

/**
 * Group lines as stored. A section group keeps labels; a medicine group (`rx`)
 * keeps medicines with advice and follow-up extras; a template (`all`) tags
 * every line with its section.
 */
export function cleanGroupItems(items: GroupItem[], section: string): GroupItem[] {
  const out: GroupItem[] = [];
  for (const it of items) {
    const brand = t(it?.brand);
    const label = t(it?.label) || brand;
    if (!label) continue;
    const labelBn = t(it?.labelBn);
    const row: GroupItem = labelBn ? { label, labelBn } : { label };
    const kind = it?.kind === "med" || brand ? "med" : it?.kind === "adv" || it?.kind === "fu" ? it.kind : "term";

    if (section !== "rx" && section !== "all") {
      if (kind === "med") throw new BadRequestException(`"${label}" is a medicine. Put medicines in a Medicine group or a Whole prescription template.`);
      out.push(row);
      continue;
    }

    if (kind === "med") {
      const med: GroupItem = { label: brand || label, kind: "med", brand: brand || label };
      if (section === "all") med.section = "rx";
      for (const k of ["medicineId", "generic", "form", "strength", "dose", "duration"] as const) {
        const v = t(it[k]);
        if (v) med[k] = v;
      }
      out.push(med);
      continue;
    }

    if (section === "rx") {
      if (kind === "term") throw new BadRequestException(`"${label}": a medicine group takes medicines, advice and follow-up lines.`);
      out.push({ ...row, kind });
      continue;
    }

    const sec = kind === "adv" || kind === "fu" ? kind : t(it.section);
    if (!(TEMPLATE_SECTIONS as readonly string[]).includes(sec)) throw new BadRequestException(`"${label}": choose the prescription section this line goes in.`);
    if (sec === "rx") throw new BadRequestException(`"${label}": add medicines with the medicine search.`);
    out.push({ ...row, section: sec });
  }
  return out;
}
