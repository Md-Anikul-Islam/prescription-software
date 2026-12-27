import type { RealtimeService } from "../realtime/realtime.service";
import { topic } from "../realtime/signals";
import { forget } from "../common/shared-cache";

export const planKeys = {
  active: (clinicId: string) => `sub:active:${clinicId}`,
  login: (clinicId: string) => `sub:login:${clinicId}`,
};

/** Up to 45 seconds, and never past the end of the paid period. */
export function planSeconds(sub: { currentPeriodEnd: Date | null }): number {
  const left = sub.currentPeriodEnd ? (sub.currentPeriodEnd.getTime() - Date.now()) / 1000 : Infinity;
  return Math.min(45, left);
}

/** Call after any saved change to a clinic's subscription, so its devices unlock (or lock) at once. */
export async function clinicPlanChanged(realtime: RealtimeService | undefined, ...clinicIds: string[]): Promise<void> {
  await forget(...clinicIds.flatMap((id) => [planKeys.active(id), planKeys.login(id)]));
  realtime?.publish(clinicIds.map(topic.clinic), "org");
}
