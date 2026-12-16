import type { RxContentV2 } from "../../content";
import { dateLong, daysBetween, toBnDigits, type PadGroup } from "../shared/padFormat";
import { isFollowUpSet } from "./model";

/** "১ মাস পর" / "২ সপ্তাহ পর" / "১০ দিন পর" */
export function afterDaysBn(days: number): string {
  if (days > 0 && days % 30 === 0) return `${toBnDigits(String(days / 30))} মাস পর`;
  if (days > 0 && days % 7 === 0) return `${toBnDigits(String(days / 7))} সপ্তাহ পর`;
  return `${toBnDigits(String(days))} দিন পর`;
}

/** "Friday, 15 January 2027" with the Bangla line under it (FEATURE_PLAN §5.9). */
export function formatFollowUp(c: RxContentV2, today: string): PadGroup[] {
  const fu = c.fu;
  if (!isFollowUpSet(fu)) return [{ lines: [] }];
  const days = fu.days ?? (fu.date ? daysBetween(today, fu.date) : null);
  const bn = [days != null && days > 0 ? afterDaysBn(days) : "", ...fu.texts].filter(Boolean).join(", ");
  const text = fu.date ? dateLong(fu.date) : bn;
  return [{ lines: [{ index: 0, text, sub: fu.date && bn ? [{ text: bn, kind: "sig" }] : undefined }] }];
}
