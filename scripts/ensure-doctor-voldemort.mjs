/**
 * Upsert demo doctor "Dr. Voldemort" into the local Postgres (same clinic as Ayesha).
 * Usage (from repo root): node scripts/ensure-doctor-voldemort.mjs
 * Login: phone +8801711999000 / BMDC V-90001 / password Doctor123!
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const apiRoot = path.join(root, "apps", "api");
const requireFromApi = createRequire(path.join(apiRoot, "package.json"));

const { PrismaClient, Role } = requireFromApi("@prisma/client");
const bcrypt = requireFromApi("bcryptjs");

const prisma = new PrismaClient();
const passwordHash = await bcrypt.hash("Doctor123!", 10);

const clinic =
  (await prisma.clinic.findFirst({ where: { inviteCode: "DEMOCLIN" } })) ||
  (await prisma.clinic.findFirst({ orderBy: { createdAt: "asc" } }));

if (!clinic) {
  console.error("No clinic found — run prisma db seed first.");
  process.exit(1);
}

const doctor = await prisma.user.upsert({
  where: { email: "voldemort@clinicalos.demo" },
  create: {
    email: "voldemort@clinicalos.demo",
    phone: "+8801711999000",
    fullName: "Dr. Voldemort",
    role: Role.DOCTOR,
    passwordHash,
    bmdcNumber: "V-90001",
    specialty: "general",
    clinicId: clinic.id,
    isActive: true,
  },
  update: {
    fullName: "Dr. Voldemort",
    phone: "+8801711999000",
    passwordHash,
    bmdcNumber: "V-90001",
    specialty: "general",
    clinicId: clinic.id,
    isActive: true,
  },
});

console.log(
  JSON.stringify(
    {
      ok: true,
      doctor: {
        id: doctor.id,
        fullName: doctor.fullName,
        email: doctor.email,
        phone: doctor.phone,
        bmdc: doctor.bmdcNumber,
        clinicId: doctor.clinicId,
        clinic: clinic.name,
      },
      login: {
        phone: "+8801711999000",
        bmdc: "V-90001",
        password: "Doctor123!",
        otp: "123456",
      },
    },
    null,
    2
  )
);

await prisma.$disconnect();
