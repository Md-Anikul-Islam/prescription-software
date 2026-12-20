/** Reading the free text of old medicine lines. Pure, with no imports, so it is tested on its own. */

/** "30 days" → "30d", "2 weeks" → "2w", "1 month" → "1m". Other words are kept as written; nothing stays empty. */
export function pastDuration(raw: string): string {
  const text = raw.trim();
  const m = /^(\d+)\s*(d|w|m|days?|weeks?|months?)$/i.exec(text);
  return m ? `${m[1]}${m[2][0].toLowerCase()}` : text;
}

/** True when an old dose carries its own unit ("1 tablet", "5 ml"), so none is added to it. */
export const doseHasUnit = (dose: string): boolean => /[a-z\u0980-\u09e5]/i.test(dose);
