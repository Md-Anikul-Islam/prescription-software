/**
 * Custom sections: the doctor's own pad sections ("Diet chart", "Exercise",
 * "Counselling"…), like digitalrx's customSections. Each has an id, titles and
 * a default column; items are free text with an optional note.
 *
 * Definitions will come from the doctor's settings (saved with editor prefs,
 * C-03). Items are stored in `RxContentV2.custom[sectionId]`.
 */
import type { CustomItem, RxContentV2 } from "../../content";
import type { PadColumn, SectionMeta } from "../types";

export type { CustomItem };

export type CustomSectionDef = {
  id: string;
  title: string;
  titleBn?: string;
  defaultColumn: PadColumn;
};

/** Pad/layout key of a custom section. Never collides with core keys. */
export type CustomSectionKey = `custom:${string}`;

export type CustomSectionMeta = SectionMeta & { key: CustomSectionKey; kind: "custom"; sectionId: string };

export const customKey = (id: string): CustomSectionKey => `custom:${id}`;

export function isCustomKey(key: string): key is CustomSectionKey {
  return key.startsWith("custom:");
}

export function customItems(c: RxContentV2, id: string): CustomItem[] {
  return c.custom?.[id] ?? [];
}

export function newCustomItem(label: string): CustomItem {
  return { label: label.trim() };
}

export function customMeta(def: CustomSectionDef): CustomSectionMeta {
  return {
    key: customKey(def.id),
    kind: "custom",
    sectionId: def.id,
    title: def.title,
    titleBn: def.titleBn ?? def.title,
    defaultColumn: def.defaultColumn,
    hideable: true,
    visibleByDefault: true,
  };
}
