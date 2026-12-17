/**
 * Soft-delete (lock) clinic assistants that were NOT created by Dr. Voldemort.
 * Usage: node scripts/cleanup-foreign-assistants.mjs
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const apiRoot = path.join(root, "apps", "api");
const requireFromApi = createRequire(path.join(apiRoot, "package.json"));
const { PrismaClient, Role } = requireFromApi("@prisma/client");

const prisma = new PrismaClient();

const doctor =
  (await prisma.user.findFirst({
    where: { email: "voldemort@clinicalos.demo", role: Role.DOCTOR },
  })) ||
  (await prisma.user.findFirst({
    where: { phone: "+8801711999000", role: Role.DOCTOR },
  }));

if (!doctor?.clinicId) {
  console.error("Dr. Voldemort not found or has no clinicId");
  process.exit(1);
}

const created = await prisma.auditLog.findMany({
  where: { actorId: doctor.id, action: "user.create", entityType: "User" },
  select: { entityId: true },
});
const keep = new Set(created.map((r) => r.entityId).filter(Boolean));

const assistants = await prisma.user.findMany({
  where: { role: Role.ASSISTANT, clinicId: doctor.clinicId },
  select: { id: true, fullName: true, email: true, phone: true, isActive: true },
});

const toRemove = assistants.filter((a) => !keep.has(a.id));
const kept = assistants.filter((a) => keep.has(a.id));

for (const a of toRemove) {
  await prisma.userChamber.deleteMany({ where: { userId: a.id } });
  await prisma.user.update({
    where: { id: a.id },
    data: { isActive: false },
  });
  await prisma.auditLog.create({
    data: {
      actorId: doctor.id,
      action: "user.lock",
      entityType: "User",
      entityId: a.id,
      meta: { reason: "cleanup-not-created-by-doctor", name: a.fullName },
    },
  });
}

console.log(
  JSON.stringify(
    {
      doctor: { id: doctor.id, name: doctor.fullName, clinicId: doctor.clinicId },
      kept: kept.map((a) => ({ id: a.id, name: a.fullName })),
      locked: toRemove.map((a) => ({ id: a.id, name: a.fullName, email: a.email, phone: a.phone })),
    },
    null,
    2
  )
);

await prisma.$disconnect();
