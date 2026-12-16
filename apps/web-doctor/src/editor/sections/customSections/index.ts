import type { SectionModule } from "../types";
import { makeCustomSectionEditor } from "./Editor";
import { formatCustomSection } from "./format";
import { customItems, customMeta, type CustomSectionDef, type CustomSectionMeta } from "./model";

export * from "./model";

export type CustomSectionModule = SectionModule<CustomSectionMeta>;

// One module per definition id, so the editor component keeps its identity across renders.
const cache = new Map<string, { def: CustomSectionDef; module: CustomSectionModule }>();

/** The section module for one of the doctor's custom sections. */
export function createCustomSection(def: CustomSectionDef): CustomSectionModule {
  const hit = cache.get(def.id);
  if (hit && hit.def.title === def.title && hit.def.titleBn === def.titleBn && hit.def.defaultColumn === def.defaultColumn) return hit.module;
  const module: CustomSectionModule = {
    def: customMeta(def),
    format: formatCustomSection(def.id),
    count: (c) => customItems(c, def.id).length,
    Editor: hit?.module.Editor ?? makeCustomSectionEditor(def),
  };
  cache.set(def.id, { def, module });
  return module;
}
