import type { PrismaClient } from "@prisma/client";
import {
  asPlanFeatures,
  FREE_PLAN_DESCRIPTION,
  FREE_PLAN_DESCRIPTION_BN,
  FREE_PLAN_FEATURES,
  FREE_PLAN_ID,
  planFeaturesIncomplete,
} from "./plan-features";

type PlanDb = Pick<PrismaClient, "subscriptionPlan">;

/**
 * Write every shared feature key onto stored plans, and create the Free plan
 * when it is missing. Existing true/false choices stay as they are.
 */
export async function ensurePlanCatalog(prisma: PlanDb) {
  await prisma.subscriptionPlan.updateMany({
    data: { maxDoctors: null, maxAssistants: null },
  });

  const plans = await prisma.subscriptionPlan.findMany({ select: { id: true, features: true } });
  for (const plan of plans) {
    if (!planFeaturesIncomplete(plan.features)) continue;
    await prisma.subscriptionPlan.update({
      where: { id: plan.id },
      data: { features: asPlanFeatures(plan.features) },
    });
  }

  const plus = await prisma.subscriptionPlan.findUnique({ where: { id: "plan-plus-seed" } });
  if (plus?.description === "Multi-doctor clinic seats with the full feature set.") {
    await prisma.subscriptionPlan.update({
      where: { id: "plan-plus-seed" },
      data: {
        description: "The full feature set for a clinic.",
        descriptionBn: "ক্লিনিকের জন্য পূর্ণ ফিচার।",
      },
    });
  }

  const free = await prisma.subscriptionPlan.findUnique({ where: { id: FREE_PLAN_ID } });
  if (free) {
    return prisma.subscriptionPlan.update({
      where: { id: FREE_PLAN_ID },
      data: {
        priceBdt: 0,
        features: FREE_PLAN_FEATURES,
        description: FREE_PLAN_DESCRIPTION,
        descriptionBn: FREE_PLAN_DESCRIPTION_BN,
      },
    });
  }

  return prisma.subscriptionPlan.create({
    data: {
      id: FREE_PLAN_ID,
      name: "Free",
      nameBn: "ফ্রি",
      priceBdt: 0,
      intervalMonths: 1,
      features: FREE_PLAN_FEATURES,
      isActive: true,
      sortOrder: 0,
      description: FREE_PLAN_DESCRIPTION,
      descriptionBn: FREE_PLAN_DESCRIPTION_BN,
      trialDays: 0,
    },
  });
}
