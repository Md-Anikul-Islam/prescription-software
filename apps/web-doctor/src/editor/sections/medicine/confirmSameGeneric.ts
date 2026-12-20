import { getDialog } from "../../../lib/dialog";
import { sharedWith } from "../../../lib/ingredients";
import type { RxLine } from "../../content";
import { formLabel, rxSigBn } from "./format";

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const describe = (l: RxLine) => `•  ${[formLabel(l.form), l.brand, l.strength].filter(Boolean).join(" ")}`;

/**
 * Asks before a group or template adds a medicine whose generic is already on
 * the pad. Exact brand+strength repeats are skipped by apply, so they are not asked.
 */
export async function confirmSameGenericAdds(existing: RxLine[], incoming: RxLine[] | undefined): Promise<boolean> {
  if (!incoming?.length) return true;
  const already = (line: RxLine) => existing.some((l) => same(l.brand, line.brand) && same(l.strength, line.strength));
  const clashes = incoming.filter((line) => !already(line) && sharedWith(line.generic, existing).lines.length);
  if (!clashes.length) return true;
  const names = [...new Set(clashes.flatMap((line) => sharedWith(line.generic, existing).names))].join(", ");
  const before = existing
    .filter((l) => clashes.some((c) => sharedWith(c.generic, [l]).lines.length))
    .map((l) => [describe(l), rxSigBn(l)].filter(Boolean).join("  —  "));
  const adding = clashes.map(describe);
  return getDialog().confirm(
    `${names} is already added:\n${before.join("\n")}\n\nThis group adds:\n${adding.join("\n")}\n\nDo you want to add anyway?`,
    { title: `Same generic: ${names}`, confirmText: "Add anyway", cancelText: "Don't add", focusCancel: true },
  );
}
