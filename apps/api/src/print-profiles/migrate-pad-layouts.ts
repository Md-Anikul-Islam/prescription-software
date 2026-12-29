/**
 * One-time move of the old Page Setting (`User.padLayout`) into print profiles
 * (P-03): one default profile per doctor and chamber.
 *
 *   npm run print-profiles:migrate -- --dry-run   list what would be created
 *   npm run print-profiles:migrate                create them
 *
 * A doctor who already has a profile in a chamber keeps it. What was moved is
 * remembered in `org_settings`, so running it again never brings back a profile
 * the doctor deleted. `padLayout` itself is left as it was.
 */
import { type Prisma, PrismaClient, Role } from "@prisma/client";
import { profileFromPadLayout } from "./pad-layout";

const DONE_KEY = "print-profiles.pad-layout.v1";

export async function migratePadLayouts(prisma: PrismaClient, dryRun: boolean) {
  const doctors = await prisma.user.findMany({
    where: { role: Role.DOCTOR },
    select: {
      id: true,
      fullName: true,
      padLayout: true,
      chambers: { select: { chamber: { select: { id: true, name: true, paperDefault: true, padAccent: true } } } },
    },
  });
  const row = await prisma.orgSetting.findUnique({ where: { key: DONE_KEY } });
  const done = new Set(Array.isArray(row?.value) ? (row.value as unknown[]).map(String) : []);
  const created: string[] = [];

  for (const d of doctors) {
    if (!d.padLayout || typeof d.padLayout !== "object" || Array.isArray(d.padLayout)) continue;
    for (const { chamber } of d.chambers) {
      const pair = `${d.id}:${chamber.id}`;
      if (done.has(pair)) continue;
      const own = await prisma.printProfile.count({ where: { doctorId: d.id, chamberId: chamber.id } });
      if (own === 0) created.push(`${d.fullName} · ${chamber.name}`);
      if (dryRun) continue;
      done.add(pair);
      const value = [...done];
      // The profile and its mark together: stopping half-way leaves nothing to repair.
      await prisma.$transaction(async (tx) => {
        if (own === 0) {
          await tx.printProfile.create({
            data: {
              doctorId: d.id,
              chamberId: chamber.id,
              name: "My page setting",
              isDefault: true,
              config: profileFromPadLayout(d.padLayout, chamber) as Prisma.InputJsonObject,
            },
          });
        }
        await tx.orgSetting.upsert({ where: { key: DONE_KEY }, create: { key: DONE_KEY, value }, update: { value } });
      });
    }
  }
  return created;
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const prisma = new PrismaClient();
  try {
    const created = await migratePadLayouts(prisma, dryRun);
    for (const line of created) console.log(`${dryRun ? "would create" : "created"}: ${line}`);
    console.log(`${created.length} print profile(s) ${dryRun ? "to create" : "created"}.`);
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
