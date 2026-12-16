import type { PlanItem, RxContentV2 } from "../../content";

export type { PlanItem };

export function newPlanItem(label: string, termId?: string): PlanItem {
  return { label: label.trim(), ...(termId ? { termId } : {}) };
}

export function countPlan(c: RxContentV2): number {
  return c.plan.length;
}
