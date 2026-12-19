/**
 * Searching templates. Every section group is also a template: the template
 * search lists whole-prescription templates and the groups of every section.
 */

import { groupItems, summary, type GroupContent, type GroupSection } from "./apply.ts";

export type Searchable = { name: string; section: GroupSection; content: GroupContent };

/**
 * Templates matching the query, best first: name starts with it, name
 * contains it, then the section name or an item in it. Within each, the given
 * order stays (the doctor's own by use, then presets).
 */
export function searchTemplates<T extends Searchable>(list: readonly T[], query: string, sectionLabel: (s: GroupSection) => string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...list];
  const tier = (t: T) => {
    const name = t.name.toLowerCase();
    if (name.startsWith(q)) return 0;
    if (name.includes(q)) return 1;
    const rest = [sectionLabel(t.section), summary(t.content), ...groupItems(t.content).map((i) => i.text)];
    return rest.some((x) => x.toLowerCase().includes(q)) ? 2 : 3;
  };
  return list
    .map((t) => ({ t, n: tier(t) }))
    .filter((x) => x.n < 3)
    .sort((a, b) => a.n - b.n)
    .map((x) => x.t);
}
