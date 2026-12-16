import type { RxContentV2 } from "../../content";
import { note, type PadGroup } from "../shared/padFormat";
import { customItems } from "./model";

export function formatCustomSection(id: string) {
  return (c: RxContentV2): PadGroup[] => [
    { lines: customItems(c, id).map((it, index) => ({ index, text: it.label, sub: note(it.note) })) },
  ];
}
