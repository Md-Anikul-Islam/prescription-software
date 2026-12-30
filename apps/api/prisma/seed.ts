import { Prisma, PrismaClient, Role, PrescriptionStatus } from "@prisma/client";
import * as bcrypt from "bcryptjs";
import * as fs from "node:fs";
import * as path from "node:path";
import { seedPresets } from "../src/presets/preset-seed";

const prisma = new PrismaClient();

/** The preset dataset folder (scripts/format-presets.ts writes it). */
function anatomyCatalogPath(): string | null {
  const candidates = [
    path.resolve(__dirname, "../../../web-doctor/public/anatomy/bp3d/catalog.json"),
    path.resolve(__dirname, "../../web-doctor/public/anatomy/bp3d/catalog.json"),
    path.resolve(process.cwd(), "../web-doctor/public/anatomy/bp3d/catalog.json"),
    path.resolve(process.cwd(), "apps/web-doctor/public/anatomy/bp3d/catalog.json"),
  ];
  return candidates.find((p) => fs.existsSync(p)) ?? null;
}

async function seedAnatomyCatalog() {
  const catalogPath = anatomyCatalogPath();
  if (!catalogPath) {
    console.warn("BodyParts3D catalog.json missing — run python scripts/import-bodyparts3d.py");
    return;
  }
  const catalog = JSON.parse(fs.readFileSync(catalogPath, "utf8")) as {
    attribution: string;
    license: string;
    meshes: Record<
      string,
      {
        id: string;
        label: string;
        file: string;
        bytes: number;
        vertices: number;
        triangles: number;
        centroid: [number, number, number];
      }
    >;
    structures: Array<{
      id: string;
      tree: string;
      conceptId: string;
      representationId?: string | null;
      name: string;
      system: string;
      elements: string[];
      kits: string[];
    }>;
  };

  await prisma.anatomyStructure.deleteMany();
  await prisma.anatomyMesh.deleteMany();

  const meshes = Object.values(catalog.meshes).map((m) => ({
    id: m.id,
    label: m.label,
    filePath: m.file,
    byteSize: m.bytes,
    vertexCount: m.vertices,
    triangleCount: m.triangles,
    centroidX: m.centroid[0],
    centroidY: m.centroid[1],
    centroidZ: m.centroid[2],
  }));
  for (let i = 0; i < meshes.length; i += 400) {
    await prisma.anatomyMesh.createMany({ data: meshes.slice(i, i + 400) });
  }

  const structures = catalog.structures.map((s) => ({
    id: s.id,
    tree: s.tree,
    conceptId: s.conceptId,
    representationId: s.representationId ?? null,
    name: s.name,
    system: s.system,
    elementIds: s.elements,
    kits: s.kits,
    license: catalog.license || "CC BY 4.0",
    attribution: catalog.attribution,
  }));
  for (let i = 0; i < structures.length; i += 400) {
    await prisma.anatomyStructure.createMany({ data: structures.slice(i, i + 400) });
  }
  console.log(`Anatomy catalog seeded: ${meshes.length} meshes, ${structures.length} structures`);
}

function presetsDir(): string {
  const candidates = [
    process.env.PRESETS_DIR?.trim(),
    path.resolve(__dirname, "../../prisma/presets"), // dist/prisma/seed.js
    path.resolve(__dirname, "presets"), // ts-node prisma/seed.ts
    path.resolve(process.cwd(), "prisma/presets"),
  ].filter(Boolean) as string[];
  return candidates.find((p) => fs.existsSync(p)) ?? candidates[candidates.length - 1];
}

/**
 * Seed subset from DGDA pack (MEDICINE_SEED_LIMIT).
 * Ongoing upsert (preserves ranking): SUPER_ADMIN POST /medicines/dgda-sync
 * or refresh pack via scripts/import-dgda-medicines.py then sync.
 */
type DgdaRow = (string | number | null)[];

function loadDgdaSubset(limit: number): Array<{
  externalId: string;
  brand: string;
  generic: string;
  strength: string | null;
  form: string | null;
  company: string | null;
  dar: string | null;
  system: string | null;
  useFor: string | null;
  priceBdt: number | null;
}> {
  // limit <= 0 means import the entire DGDA pack
  const candidates = [
    process.env.DGDA_DRUGS_PATH?.trim(),
    path.resolve(process.cwd(), "../../app-templates/frontend/clinical-os-doctor/data/dgda-drugs.js"),
    path.resolve(process.cwd(), "app-templates/frontend/clinical-os-doctor/data/dgda-drugs.js"),
    path.resolve(__dirname, "../../app-templates/frontend/clinical-os-doctor/data/dgda-drugs.js"),
    path.resolve(__dirname, "../../../app-templates/frontend/clinical-os-doctor/data/dgda-drugs.js"),
  ].filter(Boolean) as string[];

  const file = candidates.find((p) => fs.existsSync(p));
  if (!file) return [];

  const raw = fs.readFileSync(file, "utf8");
  const jsonStart = raw.indexOf("{");
  const jsonEnd = raw.lastIndexOf("}");
  if (jsonStart < 0 || jsonEnd < 0) return [];

  const kb = JSON.parse(raw.slice(jsonStart, jsonEnd + 1)) as {
    meta: { cols: string[] };
    rows: DgdaRow[];
  };

  const cols = kb.meta.cols;
  const idx = (name: string) => cols.indexOf(name);

  const mapped = kb.rows.map((row) => ({
    externalId: String(row[idx("id")] ?? ""),
    brand: String(row[idx("brand")] ?? ""),
    generic: String(row[idx("generic")] ?? ""),
    strength: row[idx("strength")] != null ? String(row[idx("strength")]) : null,
    form: row[idx("form")] != null ? String(row[idx("form")]) : null,
    company: row[idx("company")] != null ? String(row[idx("company")]) : null,
    dar: row[idx("dar")] != null ? String(row[idx("dar")]) : null,
    system: row[idx("system")] != null ? String(row[idx("system")]) : "Allopathic",
    useFor: row[idx("useFor")] != null ? String(row[idx("useFor")]) : null,
    priceBdt:
      row[idx("priceBdt")] != null && row[idx("priceBdt")] !== ""
        ? Number(row[idx("priceBdt")])
        : null,
  }));
  if (limit > 0) return mapped.slice(0, limit);
  return mapped;
}

async function linkStaff(userId: string, chamberIds: string[]) {
  for (const chamberId of chamberIds) {
    await prisma.userChamber.upsert({
      where: { userId_chamberId: { userId, chamberId } },
      create: { userId, chamberId },
      update: {},
    });
  }
}

async function upsertChamber(data: {
  name: string;
  address: string;
  phone: string;
  hours: string;
  feeBdt: number;
  padAccent: string;
  paperDefault: string;
  latitude?: number;
  longitude?: number;
  geoRadiusM?: number;
}) {
  const existing = await prisma.chamber.findFirst({ where: { name: data.name } });
  if (existing) {
    return prisma.chamber.update({
      where: { id: existing.id },
      data: { ...data, isActive: true },
    });
  }
  return prisma.chamber.create({ data });
}

async function upsertUser(data: {
  email?: string;
  phone?: string;
  fullName: string;
  role: Role;
  password?: string;
  bmdcNumber?: string;
  specialty?: string;
  clinicId?: string;
}) {
  const passwordHash = data.password ? await bcrypt.hash(data.password, 10) : null;
  const existing = await prisma.user.findFirst({
    where: {
      OR: [
        data.email ? { email: data.email } : undefined,
        data.phone ? { phone: data.phone } : undefined,
      ].filter(Boolean) as { email?: string; phone?: string }[],
    },
  });

  if (existing) {
    return prisma.user.update({
      where: { id: existing.id },
      data: {
        fullName: data.fullName,
        role: data.role,
        email: data.email ?? existing.email,
        phone: data.phone ?? existing.phone,
        passwordHash: passwordHash ?? existing.passwordHash,
        bmdcNumber: data.bmdcNumber,
        specialty: data.specialty ?? existing.specialty ?? "general",
        clinicId: data.clinicId ?? existing.clinicId,
        isActive: true,
      },
    });
  }

  return prisma.user.create({
    data: {
      email: data.email,
      phone: data.phone,
      fullName: data.fullName,
      role: data.role,
      passwordHash,
      bmdcNumber: data.bmdcNumber,
      specialty: data.specialty || "general",
      clinicId: data.clinicId,
    },
  });
}

const PLAN_FEATURES_FREE = {
  helper: false,
  helperDiagnose: false,
  library: true,
  dictation: false,
  anatomy3d: false,
  medicineSearch: false,
  prescriptionSign: false,
  patientRegister: false,
  queue: false,
  share: false,
  print: false,
  syncPush: false,
  appointments: false,
  printProfiles: false,
  assistants: false,
  chambers: true,
  doctorItems: false,
  eyeGlass: false,
  dentalChart: false,
  dietChart: false,
  physiotherapy: false,
  whatsapp: false,
  queueScreen: false,
  visitFees: false,
  assistantPresence: false,
  dayClose: false,
};

const PLAN_FEATURES_STARTER = {
  helper: true,
  helperDiagnose: false,
  library: true,
  dictation: false,
  anatomy3d: false,
  medicineSearch: true,
  prescriptionSign: true,
  patientRegister: true,
  queue: true,
  share: true,
  print: true,
  syncPush: true,
  appointments: true,
  printProfiles: true,
  assistants: true,
  chambers: true,
  doctorItems: true,
  eyeGlass: true,
  dentalChart: true,
  dietChart: true,
  physiotherapy: true,
  whatsapp: true,
  queueScreen: true,
  visitFees: true,
  assistantPresence: true,
  dayClose: true,
};

const PLAN_FEATURES_PRO = {
  helper: true,
  helperDiagnose: true,
  library: true,
  dictation: true,
  anatomy3d: true,
  medicineSearch: true,
  prescriptionSign: true,
  patientRegister: true,
  queue: true,
  share: true,
  print: true,
  syncPush: true,
  appointments: true,
  printProfiles: true,
  assistants: true,
  chambers: true,
  doctorItems: true,
  eyeGlass: true,
  dentalChart: true,
  dietChart: true,
  physiotherapy: true,
  whatsapp: true,
  queueScreen: true,
  visitFees: true,
  assistantPresence: true,
  dayClose: true,
};

const PLAN_FEATURES_PLUS = {
  ...PLAN_FEATURES_PRO,
};

/** Named demo clinics so Admin → Subscriptions is a real ledger, not leftover smoke tests. */
async function seedDemoBillingClinics(superAdminId: string) {
  const now = new Date();
  const rows = [
    {
      inviteCode: "PADMACAR",
      name: "Padma Care Chamber",
      phone: "+8801711000201",
      address: "Dhanmondi, Dhaka",
      ownerName: "Dr. Farzana Akter",
      email: "farzana.akter@clinicalos.demo",
      bmdc: "A-72001",
      planId: "plan-starter-seed",
      planName: "Starter",
      priceBdt: 1499,
      status: "ACTIVE" as const,
      periodStart: new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000),
      periodEnd: new Date(now.getTime() + 20 * 24 * 60 * 60 * 1000),
      payment: { tranId: "COSDEMOPADMA01", status: "PAID" as const, invoice: "INV-DEMO-PADMA" },
    },
    {
      inviteCode: "SURMADIA",
      name: "Surma Diagnostic Centre",
      phone: "+8801711000202",
      address: "Zindabazar, Sylhet",
      ownerName: "Dr. Mahmudul Hasan",
      email: "mahmudul.hasan@clinicalos.demo",
      bmdc: "A-72002",
      planId: "plan-pro-seed",
      planName: "Pro",
      priceBdt: 3499,
      status: "PAST_DUE" as const,
      periodStart: new Date(now.getTime() - 40 * 24 * 60 * 60 * 1000),
      periodEnd: new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000),
      // A PAID row is reconciled back to ACTIVE when the subscriptions list loads.
      payment: { tranId: "COSDEMOSURMA01", status: "EXPIRED" as const, invoice: null },
    },
    {
      inviteCode: "MEGHNAFM",
      name: "Meghna Family Clinic",
      phone: "+8801711000203",
      address: "Kandirpar, Cumilla",
      ownerName: "Dr. Rahima Begum",
      email: "rahima.begum@clinicalos.demo",
      bmdc: "A-72003",
      planId: "plan-starter-seed",
      planName: "Starter",
      priceBdt: 1499,
      status: "PENDING" as const,
      periodStart: null,
      periodEnd: null,
      payment: { tranId: "COSDEMOMEGHNA1", status: "PENDING" as const, invoice: null },
    },
    {
      inviteCode: "KARNAFUL",
      name: "Karnaphuli Mothers Clinic",
      phone: "+8801711000204",
      address: "Agrabad, Chattogram",
      ownerName: "Dr. Nusrat Jahan",
      email: "nusrat.jahan@clinicalos.demo",
      bmdc: "A-72004",
      planId: "plan-plus-seed",
      planName: "Clinic Plus",
      priceBdt: 6999,
      status: "CANCELLED" as const,
      periodStart: new Date(now.getTime() - 50 * 24 * 60 * 60 * 1000),
      periodEnd: new Date(now.getTime() - 20 * 24 * 60 * 60 * 1000),
      payment: { tranId: "COSDEMOKARNA01", status: "CANCELLED" as const, invoice: null },
    },
    {
      inviteCode: "BURIGANG",
      name: "Buriganga Chest Clinic",
      phone: "+8801711000205",
      address: "Lalbagh, Dhaka",
      ownerName: "Dr. Tanvir Ahmed",
      email: "tanvir.ahmed@clinicalos.demo",
      bmdc: "A-72005",
      planId: "plan-free-seed",
      planName: "Free",
      priceBdt: 0,
      status: "ACTIVE" as const,
      periodStart: now,
      periodEnd: null,
      payment: null,
    },
    {
      inviteCode: "JAMUNAEY",
      name: "Jamuna Eye Care",
      phone: "+8801711000206",
      address: "Sherpur Road, Bogura",
      ownerName: "Dr. Sharmin Sultana",
      email: "sharmin.sultana@clinicalos.demo",
      bmdc: "A-72006",
      planId: "plan-pro-seed",
      planName: "Pro",
      priceBdt: 3499,
      status: "PENDING" as const,
      periodStart: null,
      periodEnd: null,
      payment: { tranId: "COSDEMOJAMUNA1", status: "REVIEW" as const, invoice: null },
    },
    {
      inviteCode: "TEESTAKD",
      name: "Teesta Children Clinic",
      phone: "+8801711000207",
      address: "Jahaj Company Mor, Rangpur",
      ownerName: "Dr. Imtiaz Karim",
      email: "imtiaz.karim@clinicalos.demo",
      bmdc: "A-72007",
      planId: "plan-starter-seed",
      planName: "Starter",
      priceBdt: 1499,
      status: "ACTIVE" as const,
      periodStart: new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000),
      periodEnd: new Date(now.getTime() + 25 * 24 * 60 * 60 * 1000),
      payment: { tranId: "COSDEMOTEESTA1", status: "PAID" as const, invoice: "INV-DEMO-TEESTA" },
    },
  ];

  for (const row of rows) {
    const owner = await upsertUser({
      email: row.email,
      phone: row.phone,
      fullName: row.ownerName,
      role: Role.DOCTOR,
      password: "Doctor123!",
      bmdcNumber: row.bmdc,
      specialty: "general",
    });
    let clinic = await prisma.clinic.findUnique({ where: { inviteCode: row.inviteCode } });
    if (!clinic) {
      clinic = await prisma.clinic.create({
        data: {
          name: row.name,
          phone: row.phone,
          address: row.address,
          inviteCode: row.inviteCode,
          ownerUserId: owner.id,
        },
      });
    } else {
      clinic = await prisma.clinic.update({
        where: { id: clinic.id },
        data: { name: row.name, phone: row.phone, address: row.address, ownerUserId: owner.id },
      });
    }
    await prisma.user.update({ where: { id: owner.id }, data: { clinicId: clinic.id } });
    const chamber = await prisma.chamber.findFirst({
      where: { users: { some: { userId: owner.id } } },
    });
    if (!chamber) {
      const created = await prisma.chamber.create({ data: { name: "Default chamber" } });
      await prisma.userChamber.create({ data: { userId: owner.id, chamberId: created.id } });
    }

    let sub = await prisma.subscription.findFirst({
      where: { clinicId: clinic.id },
      orderBy: { createdAt: "desc" },
    });
    const subData = {
      planId: row.planId,
      status: row.status,
      currentPeriodStart: row.periodStart,
      currentPeriodEnd: row.periodEnd,
      paymentNote: "Seed demo clinic",
      activatedById: row.status === "ACTIVE" || row.status === "PAST_DUE" ? superAdminId : null,
      activatedAt: row.status === "ACTIVE" || row.status === "PAST_DUE" ? row.periodStart : null,
    };
    if (!sub) {
      sub = await prisma.subscription.create({ data: { clinicId: clinic.id, ...subData } });
    } else {
      sub = await prisma.subscription.update({ where: { id: sub.id }, data: subData });
    }

    if (!row.payment) continue;
    const paidAt = row.payment.status === "PAID" ? row.periodStart || now : null;
    const payment = await prisma.billingPayment.upsert({
      where: { tranId: row.payment.tranId },
      create: {
        tranId: row.payment.tranId,
        clinicId: clinic.id,
        subscriptionId: sub.id,
        planId: row.planId,
        amountBdt: row.priceBdt,
        status: row.payment.status,
        paidAt,
        returnTarget: "store",
      },
      update: {
        clinicId: clinic.id,
        subscriptionId: sub.id,
        planId: row.planId,
        amountBdt: row.priceBdt,
        status: row.payment.status,
        paidAt,
      },
    });
    if (row.payment.invoice) {
      await prisma.billingInvoice.upsert({
        where: { number: row.payment.invoice },
        create: {
          number: row.payment.invoice,
          clinicId: clinic.id,
          subscriptionId: sub.id,
          paymentId: payment.id,
          planName: row.planName,
          amountBdt: row.priceBdt,
          periodStart: row.periodStart,
          periodEnd: row.periodEnd,
          paidAt,
          status: "PAID",
        },
        update: {
          clinicId: clinic.id,
          subscriptionId: sub.id,
          paymentId: payment.id,
          amountBdt: row.priceBdt,
          paidAt,
          status: "PAID",
        },
      });
    }
  }
}

async function main() {
  // 0 / unset = entire DGDA pack (~50k). Set MEDICINE_SEED_LIMIT=3000 for a smaller demo.
  const medicineLimitRaw = process.env.MEDICINE_SEED_LIMIT;
  const medicineLimit =
    medicineLimitRaw === undefined || medicineLimitRaw === ""
      ? 0
      : Number(medicineLimitRaw);

  const superAdmin = await upsertUser({
    email: "superadmin@clinicalos.local",
    phone: "+8801711000099",
    fullName: "Super Admin",
    role: Role.SUPER_ADMIN,
    password: "SuperAdmin123!",
  });

  const admin = await upsertUser({
    email: "admin@clinicalos.local",
    phone: "+8801711000088",
    fullName: "Platform Admin",
    role: Role.ADMIN,
    password: "Admin123!",
  });

  const salesManager = await upsertUser({
    email: "sales@clinicalos.local",
    phone: "+8801711000071",
    fullName: "Sales Manager",
    role: Role.SALES,
    password: "Sales123!",
  });
  await prisma.user.update({ where: { id: salesManager.id }, data: { companyManager: true, clinicId: null } });
  await upsertUser({
    email: "agent@clinicalos.local",
    phone: "+8801711000072",
    fullName: "Field Agent",
    role: Role.AGENT,
    password: "Agent123!",
  });
  await prisma.user.updateMany({
    where: { email: "agent@clinicalos.local", referralCode: null },
    data: { referralCode: "AG-DEMO01", clinicId: null },
  });
  await upsertUser({
    email: "callcenter@clinicalos.local",
    phone: "+8801711000073",
    fullName: "Call Center",
    role: Role.CALL_CENTER,
    password: "Call123!",
  });
  await upsertUser({
    email: "support@clinicalos.local",
    phone: "+8801711000074",
    fullName: "Support Staff",
    role: Role.SUPPORT,
    password: "Support123!",
  });
  await upsertUser({
    email: "analytics@clinicalos.local",
    phone: "+8801711000075",
    fullName: "Analytics Staff",
    role: Role.ANALYTICS,
    password: "Analytics123!",
  });
  await upsertUser({
    email: "billing@clinicalos.local",
    phone: "+8801711000076",
    fullName: "Billing Staff",
    role: Role.BILLING,
    password: "Billing123!",
  });

  await upsertUser({
    email: "clinic.admin@clinicalos.local",
    phone: "+8801711000087",
    fullName: "Green Life Clinic Admin",
    role: Role.ADMIN,
    password: "Admin123!",
  });

  // Primary demo doctor (clinic-day OTP login)
  const doctor = await upsertUser({
    email: "ayesha.rahman@clinicalos.demo",
    phone: "+8801711000000",
    fullName: "Dr. Ayesha Rahman",
    role: Role.DOCTOR,
    password: "Doctor123!",
    bmdcNumber: "A-54321",
    specialty: "general",
  });

  const doctors = [
    doctor,
    await upsertUser({
      email: "imran.cardiology@clinicalos.demo",
      phone: "+8801711000010",
      fullName: "Dr. Imran Hossain",
      role: Role.DOCTOR,
      password: "Doctor123!",
      bmdcNumber: "A-61001",
      specialty: "cardiology",
    }),
    await upsertUser({
      email: "sabrina.pediatrics@clinicalos.demo",
      phone: "+8801711000011",
      fullName: "Dr. Sabrina Kabir",
      role: Role.DOCTOR,
      password: "Doctor123!",
      bmdcNumber: "A-61002",
      specialty: "pediatrics",
    }),
    await upsertUser({
      email: "nabil.medicine@clinicalos.demo",
      phone: "+8801711000012",
      fullName: "Dr. Nabil Chowdhury",
      role: Role.DOCTOR,
      password: "Doctor123!",
      bmdcNumber: "A-61003",
      specialty: "medicine",
    }),
    await upsertUser({
      email: "farhana.gynae@clinicalos.demo",
      phone: "+8801711000013",
      fullName: "Dr. Farhana Ahmed",
      role: Role.DOCTOR,
      password: "Doctor123!",
      bmdcNumber: "A-61004",
      specialty: "gynecology",
    }),
    await upsertUser({
      email: "tariq.ortho@clinicalos.demo",
      phone: "+8801711000014",
      fullName: "Dr. Tariq Hasan",
      role: Role.DOCTOR,
      password: "Doctor123!",
      bmdcNumber: "A-61005",
      specialty: "orthopedics",
    }),
    await upsertUser({
      email: "laila.derm@clinicalos.demo",
      phone: "+8801711000015",
      fullName: "Dr. Laila Sultana",
      role: Role.DOCTOR,
      password: "Doctor123!",
      bmdcNumber: "A-61006",
      specialty: "dermatology",
    }),
    await upsertUser({
      email: "reza.ent@clinicalos.demo",
      phone: "+8801711000016",
      fullName: "Dr. Rezaul Karim",
      role: Role.DOCTOR,
      password: "Doctor123!",
      bmdcNumber: "A-61007",
      specialty: "ent",
    }),
  ];

  const assistant = await upsertUser({
    email: "assistant@clinicalos.local",
    phone: "+8801711222333",
    fullName: "Rina Akter",
    role: Role.ASSISTANT,
    password: "Assistant123!",
  });

  const assistants = [
    assistant,
    await upsertUser({
      email: "shila.desk@clinicalos.local",
      phone: "+8801711222334",
      fullName: "Shila Banu",
      role: Role.ASSISTANT,
      password: "Assistant123!",
    }),
    await upsertUser({
      email: "masud.desk@clinicalos.local",
      phone: "+8801711222335",
      fullName: "Masud Rana",
      role: Role.ASSISTANT,
      password: "Assistant123!",
    }),
    await upsertUser({
      email: "joya.uttara@clinicalos.local",
      phone: "+8801711222336",
      fullName: "Joya Sarker",
      role: Role.ASSISTANT,
      password: "Assistant123!",
    }),
    await upsertUser({
      email: "kabir.mirpur@clinicalos.local",
      phone: "+8801711222337",
      fullName: "Kabir Uddin",
      role: Role.ASSISTANT,
      password: "Assistant123!",
    }),
  ];

  const patientUser = await upsertUser({
    phone: "+8801811000001",
    fullName: "Karim Hossain",
    role: Role.PATIENT,
    password: "Patient123!",
  });

  const pharmacist = await upsertUser({
    email: "pharmacy@clinicalos.local",
    fullName: "City Pharmacy Desk",
    role: Role.PHARMACIST,
    password: "Pharmacy123!",
  });
  await upsertUser({
    email: "pharmacy.uttara@clinicalos.local",
    phone: "+8801711333444",
    fullName: "Uttara Pharmacy Counter",
    role: Role.PHARMACIST,
    password: "Pharmacy123!",
  });
  await upsertUser({
    email: "pharmacy.dhanmondi@clinicalos.local",
    phone: "+8801711333445",
    fullName: "Dhanmondi Pharmacy Counter",
    role: Role.PHARMACIST,
    password: "Pharmacy123!",
  });

  const primaryChamber = await upsertChamber({
    name: "Green Life Chamber",
    address: "House 12, Road 4, Dhanmondi, Dhaka-1209",
    phone: "+8802-55000000",
    hours: "Sat–Thu 18:00–21:00",
    feeBdt: 800,
    padAccent: "#0b5f4b",
    paperDefault: "a5",
    latitude: 23.7461,
    longitude: 90.3742,
    geoRadiusM: 2000,
  });
  const chamberUttara = await upsertChamber({
    name: "Uttara Evening Clinic",
    address: "Sector 7, Road 12, Uttara, Dhaka-1230",
    phone: "+8802-48900000",
    hours: "Sat–Thu 17:00–20:30",
    feeBdt: 600,
    padAccent: "#0b4f6c",
    paperDefault: "a4",
    latitude: 23.8759,
    longitude: 90.3795,
    geoRadiusM: 2500,
  });
  const chamberMirpur = await upsertChamber({
    name: "Mirpur Family Care",
    address: "Plot 5, Road 2, Section 10, Mirpur, Dhaka-1216",
    phone: "+8802-9001100",
    hours: "Sat–Thu 16:00–21:00",
    feeBdt: 500,
    padAccent: "#5b2c6f",
    paperDefault: "a5",
    latitude: 23.8069,
    longitude: 90.3686,
    geoRadiusM: 2000,
  });
  const chamberGulshan = await upsertChamber({
    name: "Gulshan Specialty Desk",
    address: "Road 53, Gulshan-2, Dhaka-1212",
    phone: "+8802-9882200",
    hours: "Sat–Thu 10:00–13:00, 18:00–21:00",
    feeBdt: 1200,
    padAccent: "#1a5276",
    paperDefault: "a4",
    latitude: 23.7925,
    longitude: 90.4078,
    geoRadiusM: 2000,
  });
  const chamberMotijheel = await upsertChamber({
    name: "Motijheel Corporate Clinic",
    address: "Dilusha Center, Motijheel C/A, Dhaka-1000",
    phone: "+8802-9564400",
    hours: "Sun–Thu 09:00–14:00",
    feeBdt: 700,
    padAccent: "#117a65",
    paperDefault: "a5",
    latitude: 23.733,
    longitude: 90.4172,
    geoRadiusM: 2000,
  });
  const chambers = [
    primaryChamber,
    chamberUttara,
    chamberMirpur,
    chamberGulshan,
    chamberMotijheel,
  ];

  // Staff ↔ chamber matrix (doctors cover specialties; assistants cover desks)
  await linkStaff(doctor.id, [primaryChamber.id, chamberUttara.id, chamberGulshan.id]);
  await linkStaff(doctors[1].id, [primaryChamber.id, chamberGulshan.id]); // cardio
  await linkStaff(doctors[2].id, [chamberMirpur.id, primaryChamber.id]); // peds
  await linkStaff(doctors[3].id, [chamberMotijheel.id, primaryChamber.id]); // medicine
  await linkStaff(doctors[4].id, [chamberGulshan.id, chamberUttara.id]); // gynae
  await linkStaff(doctors[5].id, [chamberMirpur.id, chamberMotijheel.id]); // ortho
  await linkStaff(doctors[6].id, [chamberUttara.id, chamberMirpur.id]); // derm
  await linkStaff(doctors[7].id, [chamberMotijheel.id, chamberGulshan.id]); // ent

  await linkStaff(assistant.id, [primaryChamber.id, chamberUttara.id]);
  await linkStaff(assistants[1].id, [primaryChamber.id, chamberMirpur.id]);
  await linkStaff(assistants[2].id, [chamberMotijheel.id, primaryChamber.id]);
  await linkStaff(assistants[3].id, [chamberUttara.id, chamberGulshan.id]);
  await linkStaff(assistants[4].id, [chamberMirpur.id, chamberMotijheel.id]);

  async function upsertPatient(data: {
    name: string;
    nameBn?: string;
    phone: string;
    ageYears?: number;
    sex?: string;
    weightKg?: number;
    heightCm?: number;
    bloodGroup?: string;
    address?: string;
    chronicMeds?: string[];
    allergies?: string[];
    conditions?: string[];
    ownerDoctorId?: string;
  }) {
    const ownerId = data.ownerDoctorId || doctor.id;
    const existing = await prisma.patient.findFirst({ where: { phone: data.phone } });
    if (existing) {
      return prisma.patient.update({
        where: { id: existing.id },
        data: {
          name: data.name,
          nameBn: data.nameBn ?? existing.nameBn,
          ageYears: data.ageYears ?? existing.ageYears,
          sex: data.sex ?? existing.sex,
          weightKg: data.weightKg ?? existing.weightKg,
          heightCm: data.heightCm ?? existing.heightCm,
          bloodGroup: data.bloodGroup ?? existing.bloodGroup,
          address: data.address ?? existing.address,
          chronicMeds: data.chronicMeds ?? existing.chronicMeds,
          allergies: data.allergies ?? existing.allergies,
          conditions: data.conditions ?? existing.conditions,
          ownerDoctorId: ownerId,
        },
      });
    }
    return prisma.patient.create({
      data: {
        name: data.name,
        nameBn: data.nameBn,
        phone: data.phone,
        ageYears: data.ageYears,
        sex: data.sex,
        weightKg: data.weightKg,
        heightCm: data.heightCm,
        bloodGroup: data.bloodGroup,
        address: data.address,
        chronicMeds: data.chronicMeds || [],
        allergies: data.allergies || [],
        conditions: data.conditions || [],
        ownerDoctorId: ownerId,
      },
    });
  }

  // Diverse clinic-day patients (always refresh clinical chart fields on re-seed).
  const patient = await upsertPatient({
    name: "Karim Hossain",
    nameBn: "করিম হোসেন",
    phone: "+8801811000001",
    ageYears: 42,
    sex: "male",
    weightKg: 72,
    heightCm: 168,
    bloodGroup: "B+",
    address: "Mirpur-10, Dhaka",
    chronicMeds: ["Metformin 500 mg BID", "Amlodipine 5 mg OD"],
    allergies: ["Penicillin", "Sulfa drugs"],
    conditions: ["Type 2 Diabetes Mellitus", "Hypertension"],
  });

  // Phase 2 lab/LIS sample rows (idempotent by name+patient)
  async function ensureLab(
    patientId: string,
    row: { name: string; value: string; unit?: string; flag?: string; source?: string }
  ) {
    const existing = await prisma.labObservation.findFirst({
      where: { patientId, name: row.name },
    });
    if (existing) {
      return prisma.labObservation.update({
        where: { id: existing.id },
        data: {
          value: row.value,
          unit: row.unit || null,
          flag: row.flag || null,
          source: row.source || "manual",
        },
      });
    }
    return prisma.labObservation.create({
      data: {
        patientId,
        name: row.name,
        value: row.value,
        unit: row.unit || null,
        flag: row.flag || null,
        source: row.source || "manual",
      },
    });
  }
  await ensureLab(patient.id, {
    name: "HbA1c",
    value: "7.8",
    unit: "%",
    flag: "H",
    source: "lis",
  });
  await ensureLab(patient.id, {
    name: "Creatinine",
    value: "1.1",
    unit: "mg/dL",
    flag: "N",
    source: "lis",
  });
  const patientAsthma = await upsertPatient({
    name: "Nusrat Jahan",
    nameBn: "নুসরাত জাহান",
    phone: "+8801811000002",
    ageYears: 28,
    sex: "female",
    weightKg: 61,
    heightCm: 158,
    bloodGroup: "O+",
    address: "Banani, Dhaka",
    chronicMeds: ["Salbutamol inhaler PRN", "Budesonide inhaler BID"],
    allergies: ["NSAID", "Aspirin", "Ibuprofen"],
    conditions: ["Bronchial asthma", "Allergic rhinitis"],
  });
  const patientPeds = await upsertPatient({
    name: "Ayaan Rahman",
    nameBn: "আয়ান রহমান",
    phone: "+8801811000003",
    ageYears: 6,
    sex: "male",
    weightKg: 18,
    heightCm: 112,
    bloodGroup: "A+",
    address: "Uttara, Dhaka",
    chronicMeds: [],
    allergies: ["Egg protein"],
    conditions: ["Recurrent viral URTI"],
  });
  const patientGeriatric = await upsertPatient({
    name: "Abdul Karim Mia",
    nameBn: "আব্দুল করিম মিয়া",
    phone: "+8801811000004",
    ageYears: 74,
    sex: "male",
    weightKg: 55,
    heightCm: 162,
    bloodGroup: "AB+",
    address: "Old Dhaka",
    chronicMeds: ["Furosemide 40 mg OD", "Bisoprolol 2.5 mg OD", "Iron sucrose protocol"],
    allergies: ["Codeine", "Morphine"],
    conditions: ["CKD stage 3", "IHD", "BPH"],
  });
  const patientNkda = await upsertPatient({
    name: "Fatema Begum",
    nameBn: "ফাতেমা বেগম",
    phone: "+8801811000005",
    ageYears: 35,
    sex: "female",
    weightKg: 58,
    heightCm: 156,
    bloodGroup: "B+",
    address: "Mohammadpur, Dhaka",
    chronicMeds: ["Iron + Folic acid OD", "Calcium OD"],
    allergies: [],
    conditions: ["Pregnancy — 24 weeks", "Anemia"],
  });
  const patientMulti = await upsertPatient({
    name: "Rafiul Islam",
    nameBn: "রাফিউল ইসলাম",
    phone: "+8801811000006",
    ageYears: 51,
    sex: "male",
    weightKg: 78,
    heightCm: 170,
    bloodGroup: "A+",
    address: "Mirpur, Dhaka",
    chronicMeds: ["Tiotropium inhaler OD", "Aspirin 75 mg OD", "Atorvastatin 20 mg OD"],
    allergies: ["Penicillin", "Cephalosporin", "Quinolone"],
    conditions: ["COPD", "GERD", "Osteoarthritis"],
  });
  const patientOthers = await upsertPatient({
    name: "Samira Chowdhury",
    nameBn: "সামিরা চৌধুরী",
    phone: "+8801811000007",
    ageYears: 31,
    sex: "Others",
    weightKg: 64,
    heightCm: 165,
    bloodGroup: "O-",
    address: "Dhanmondi, Dhaka",
    chronicMeds: ["Sertraline 50 mg OD"],
    allergies: ["Latex", "Iodine contrast"],
    conditions: ["Migraine", "Anxiety disorder"],
  });
  const patientChildFree = await upsertPatient({
    name: "Meherun Nesa",
    nameBn: "মেহেরুন নেসা",
    phone: "+8801811000008",
    ageYears: 19,
    sex: "female",
    weightKg: 52,
    heightCm: 158,
    bloodGroup: "B-",
    address: "Bashundhara, Dhaka",
    chronicMeds: [],
    allergies: ["Seafood", "Prawn"],
    conditions: ["Atopic dermatitis"],
    ownerDoctorId: doctors[6].id,
  });
  await upsertPatient({
    name: "Shahidul Alam",
    nameBn: "শাহিদুল আলম",
    phone: "+8801811000009",
    ageYears: 58,
    sex: "male",
    weightKg: 81,
    heightCm: 172,
    bloodGroup: "O+",
    address: "Gulshan, Dhaka",
    chronicMeds: ["Aspirin 75 mg OD", "Atorvastatin 40 mg OD"],
    allergies: ["ACE inhibitor cough (history)"],
    conditions: ["Ischemic heart disease", "Dyslipidemia"],
    ownerDoctorId: doctors[1].id,
  });
  await upsertPatient({
    name: "Tania Akter",
    nameBn: "তানিয়া আক্তার",
    phone: "+8801811000010",
    ageYears: 33,
    sex: "female",
    allergies: [],
    conditions: ["PCOS", "Infertility workup"],
    ownerDoctorId: doctors[4].id,
  });
  await upsertPatient({
    name: "Hasan Mahmud",
    nameBn: "হাসান মাহমুদ",
    phone: "+8801811000011",
    ageYears: 45,
    sex: "male",
    allergies: ["Diclofenac"],
    conditions: ["Lumbar spondylosis"],
    ownerDoctorId: doctors[5].id,
  });
  await upsertPatient({
    name: "Riya Das",
    nameBn: "রিয়া দাস",
    phone: "+8801811000012",
    ageYears: 9,
    sex: "female",
    allergies: ["Peanut"],
    conditions: ["Childhood asthma"],
    ownerDoctorId: doctors[2].id,
  });
  await upsertPatient({
    name: "Anwar Hossain",
    nameBn: "আনোয়ার হোসেন",
    phone: "+8801811000013",
    ageYears: 62,
    sex: "male",
    allergies: [],
    conditions: ["Type 2 DM", "Peripheral neuropathy"],
    ownerDoctorId: doctors[3].id,
  });
  await upsertPatient({
    name: "Priya Sultana",
    nameBn: "প্রিয়া সুলতানা",
    phone: "+8801811000014",
    ageYears: 24,
    sex: "female",
    allergies: ["Nickel"],
    conditions: ["Acne vulgaris", "Contact dermatitis"],
    ownerDoctorId: doctors[6].id,
  });
  await upsertPatient({
    name: "Kamrul Hasan",
    nameBn: "কামরুল হাসান",
    phone: "+8801811000015",
    ageYears: 40,
    sex: "male",
    allergies: [],
    conditions: ["Chronic sinusitis", "Allergic rhinitis"],
    ownerDoctorId: doctors[7].id,
  });

  // Import / top-up full DGDA formulary (skipDuplicates keeps Super Admin ranking).
  const medicineCountBefore = await prisma.medicine.count();
  const rows = loadDgdaSubset(medicineLimit);
  // eslint-disable-next-line no-console
  console.log(
    `Medicines: loading ${rows.length || 0} DGDA rows (limit=${medicineLimit || "ALL"}; db had ${medicineCountBefore})…`
  );
  if (rows.length === 0 && medicineCountBefore === 0) {
    await prisma.medicine.createMany({
      data: [
        {
          externalId: "SAMPLE-1",
          brand: "Napa",
          generic: "Paracetamol",
          strength: "500 mg",
          form: "Tablet",
          company: "Beximco",
          searchRank: 10,
          boostScore: 100,
        },
        {
          externalId: "SAMPLE-2",
          brand: "Seclo",
          generic: "Omeprazole",
          strength: "20 mg",
          form: "Capsule",
          company: "Square",
          searchRank: 20,
          boostScore: 50,
        },
        {
          externalId: "SAMPLE-3",
          brand: "Amodis",
          generic: "Amlodipine",
          strength: "5 mg",
          form: "Tablet",
          company: "Square",
          searchRank: 30,
          boostScore: 0,
        },
        {
          externalId: "SAMPLE-4",
          brand: "Azithrocin",
          generic: "Azithromycin",
          strength: "500 mg",
          form: "Tablet",
          company: "Beximco",
          searchRank: 40,
          boostScore: 20,
        },
        {
          externalId: "SAMPLE-5",
          brand: "Montair",
          generic: "Montelukast",
          strength: "10 mg",
          form: "Tablet",
          company: "ACI",
          searchRank: 50,
          boostScore: 10,
        },
      ],
    });
  } else if (rows.length > 0) {
    const chunk = 1000;
    for (let i = 0; i < rows.length; i += chunk) {
      const slice = rows.slice(i, i + chunk).filter((r) => r.externalId && (r.brand || r.generic));
      await prisma.medicine.createMany({
        data: slice.map((r, idx) => ({
          ...r,
          searchRank: 1000 + i + idx,
          boostScore: 0,
        })),
        skipDuplicates: true,
      });
      if ((i / chunk) % 10 === 0) {
        // eslint-disable-next-line no-console
        console.log(`  …medicines ${Math.min(i + chunk, rows.length)}/${rows.length}`);
      }
    }
  }

  // Boost common brands so Super Admin ranking + CDSS demos are visible out of the box
  await prisma.medicine.updateMany({
    where: { brand: { equals: "Napa", mode: "insensitive" } },
    data: { boostScore: 1000, searchRank: 1 },
  });
  await prisma.medicine.updateMany({
    where: { brand: { equals: "Amodis", mode: "insensitive" } },
    data: { boostScore: 800, searchRank: 2 },
  });
  await prisma.medicine.updateMany({
    where: { brand: { equals: "Seclo", mode: "insensitive" } },
    data: { boostScore: 600, searchRank: 3 },
  });

  // Clinical presets (terms + groups) for every specialty: only when the dataset changed.
  const presets = await seedPresets(prisma, presetsDir(), { force: process.env.PRESETS_SEED_FORCE === "1" });
  // eslint-disable-next-line no-console
  console.log(
    "reason" in presets
      ? `Presets: skipped (${presets.reason})`
      : `Presets: ${presets.terms} new terms, ${presets.raised} raised, ${presets.groups} new groups from ${presets.files} files (dataset ${presets.hash})`,
  );

  async function ensureSignedRx(opts: {
    verifyCode: string;
    shareToken: string;
    patientId: string;
    diagnosis: string;
    chiefComplaint?: string;
    advice?: string;
    adviceBn?: string;
    followUpDate?: string;
    lines: Array<{
      brand: string;
      generic?: string;
      strength?: string;
      dose?: string;
      frequency?: string;
      duration?: string;
      instructions?: string;
      instructionsBn?: string;
    }>;
    daysAgo?: number;
    status?: PrescriptionStatus;
    version?: number;
  }) {
    const existing = await prisma.prescription.findFirst({
      where: { OR: [{ verifyCode: opts.verifyCode }, { shareToken: opts.shareToken }] },
    });
    if (existing) return existing;
    const signedAt = new Date();
    if (opts.daysAgo) signedAt.setDate(signedAt.getDate() - opts.daysAgo);
    return prisma.prescription.create({
      data: {
        patientId: opts.patientId,
        doctorId: doctor.id,
        chamberId: primaryChamber.id,
        status: opts.status || PrescriptionStatus.SIGNED,
        version: opts.version || 1,
        chiefComplaint: opts.chiefComplaint,
        diagnosis: opts.diagnosis,
        advice: opts.advice,
        adviceBn: opts.adviceBn,
        followUpDate: opts.followUpDate,
        signedAt: opts.status === PrescriptionStatus.DRAFT ? null : signedAt,
        shareToken: opts.shareToken,
        verifyCode: opts.verifyCode,
        lines: {
          create: opts.lines.map((line, i) => ({ ...line, sortOrder: i })),
        },
      },
    });
  }

  await ensureSignedRx({
    verifyCode: "DEMO01",
    shareToken: "demo-share-karim",
    patientId: patient.id,
    chiefComplaint: "Follow-up diabetes and BP",
    diagnosis: "Type 2 DM — follow-up; HTN controlled",
    advice: "Low sugar / low salt diet; check FBS in 2 weeks",
    adviceBn: "কম চিনি ও লবণ; ২ সপ্তাহ পর FBS করান",
    followUpDate: "in 14 days",
    daysAgo: 7,
    lines: [
      {
        brand: "Amodis",
        generic: "Amlodipine",
        strength: "5 mg",
        dose: "1 tablet",
        frequency: "OD",
        duration: "30 days",
        instructions: "After food",
        instructionsBn: "খাবারের পর",
      },
      {
        brand: "Napa",
        generic: "Paracetamol",
        strength: "500 mg",
        dose: "1 tablet",
        frequency: "SOS",
        duration: "5 days",
        instructions: "If fever/pain",
      },
    ],
  });

  await ensureSignedRx({
    verifyCode: "DEMO02",
    shareToken: "demo-share-nusrat",
    patientId: patientAsthma.id,
    chiefComplaint: "Wheeze and cough 3 days",
    diagnosis: "Acute asthma exacerbation — mild",
    advice: "Avoid dust/smoke; spacer technique; ER if distress",
    adviceBn: "ধোঁয়া/ধুলা এড়ান; কষ্ট হলে জরুরি",
    followUpDate: "in 7 days",
    daysAgo: 2,
    lines: [
      {
        brand: "Montair",
        generic: "Montelukast",
        strength: "10 mg",
        dose: "1 tablet",
        frequency: "OD night",
        duration: "14 days",
        instructions: "At bedtime",
      },
      {
        brand: "Napa",
        generic: "Paracetamol",
        strength: "500 mg",
        dose: "1 tablet",
        frequency: "TID",
        duration: "3 days",
        instructions: "Prefer over NSAID (allergy)",
      },
    ],
  });

  await ensureSignedRx({
    verifyCode: "DEMO03",
    shareToken: "demo-share-ayaan",
    patientId: patientPeds.id,
    chiefComplaint: "Fever and runny nose",
    diagnosis: "Viral URTI — pediatric",
    advice: "Fluids; tepid sponge; return if lethargy / poor intake",
    daysAgo: 1,
    lines: [
      {
        brand: "Napa",
        generic: "Paracetamol",
        strength: "120 mg/5 ml",
        dose: "5 ml",
        frequency: "TID",
        duration: "3 days",
        instructions: "After food; weight-based",
      },
    ],
  });

  await ensureSignedRx({
    verifyCode: "DEMO04",
    shareToken: "demo-share-abdul",
    patientId: patientGeriatric.id,
    chiefComplaint: "Leg swelling, reduced urine",
    diagnosis: "CKD stage 3 with fluid retention — review",
    advice: "Renal dosing; avoid NSAIDs; nephrology if Cr rises",
    daysAgo: 14,
    lines: [
      {
        brand: "Seclo",
        generic: "Omeprazole",
        strength: "20 mg",
        dose: "1 capsule",
        frequency: "OD",
        duration: "14 days",
        instructions: "Before breakfast",
      },
    ],
  });

  await ensureSignedRx({
    verifyCode: "DEMO05",
    shareToken: "demo-share-rafiul",
    patientId: patientMulti.id,
    chiefComplaint: "Heartburn and knee pain",
    diagnosis: "GERD; OA knee — avoid quinolone/penicillin",
    advice: "Elevate head of bed; physio for knee",
    daysAgo: 4,
    lines: [
      {
        brand: "Seclo",
        generic: "Omeprazole",
        strength: "20 mg",
        dose: "1 capsule",
        frequency: "BD",
        duration: "14 days",
        instructions: "Before meals",
      },
      {
        brand: "Napa",
        generic: "Paracetamol",
        strength: "500 mg",
        dose: "1 tablet",
        frequency: "TID",
        duration: "5 days",
        instructions: "Avoid NSAID if stomach upset",
      },
    ],
  });

  // Today's queue — waiting / called / done mix (Green Life)
  // UTC-noon encoding so Postgres DATE matches clinic calendar (not local-midnight off-by-one).
  const visitDate = new Date(
    Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate(), 12, 0, 0)
  );
  const queueSeeds: Array<{
    patientId: string;
    serial: number;
    status: string;
    feeBdt: number;
    vitals: Record<string, unknown>;
  }> = [
    {
      patientId: patient.id,
      serial: 1,
      status: "waiting",
      feeBdt: 800,
      vitals: { bp: "138/86", pulse: 82, tempC: 36.8, spo2: 98 },
    },
    {
      patientId: patientAsthma.id,
      serial: 2,
      status: "current",
      feeBdt: 800,
      vitals: { bp: "118/74", pulse: 96, tempC: 37.2, spo2: 95, rr: 22 },
    },
    {
      patientId: patientPeds.id,
      serial: 3,
      status: "waiting",
      feeBdt: 500,
      vitals: { pulse: 110, tempC: 38.4, weightKg: 18 },
    },
    {
      patientId: patientNkda.id,
      serial: 4,
      status: "waiting",
      feeBdt: 800,
      vitals: { bp: "110/70", pulse: 88, tempC: 36.6 },
    },
    {
      patientId: patientGeriatric.id,
      serial: 5,
      status: "done",
      feeBdt: 800,
      vitals: { bp: "150/90", pulse: 72, spo2: 97 },
    },
  ];
  for (const q of queueSeeds) {
    await prisma.queueItem.upsert({
      where: {
        chamberId_visitDate_serial: {
          chamberId: primaryChamber.id,
          visitDate,
          serial: q.serial,
        },
      },
      create: {
        chamberId: primaryChamber.id,
        patientId: q.patientId,
        serial: q.serial,
        status: q.status,
        feeBdt: q.feeBdt,
        vitalsJson: q.vitals as Prisma.InputJsonValue,
        visitDate,
      },
      update: {
        patientId: q.patientId,
        status: q.status,
        feeBdt: q.feeBdt,
        vitalsJson: q.vitals as Prisma.InputJsonValue,
      },
    });
  }

  // Second chamber — sex Others + food allergy cases on today's board
  for (const q of [
    {
      patientId: patientOthers.id,
      serial: 1,
      status: "waiting",
      feeBdt: 600,
      vitals: { bp: "122/78", pulse: 74 },
    },
    {
      patientId: patientChildFree.id,
      serial: 2,
      status: "waiting",
      feeBdt: 600,
      vitals: { bp: "108/68", pulse: 80 },
    },
    {
      patientId: patientMulti.id,
      serial: 3,
      status: "current",
      feeBdt: 600,
      vitals: { bp: "128/82", pulse: 90, spo2: 96 },
    },
  ]) {
    await prisma.queueItem.upsert({
      where: {
        chamberId_visitDate_serial: {
          chamberId: chamberUttara.id,
          visitDate,
          serial: q.serial,
        },
      },
      create: {
        chamberId: chamberUttara.id,
        patientId: q.patientId,
        serial: q.serial,
        status: q.status,
        feeBdt: q.feeBdt,
        vitalsJson: q.vitals as Prisma.InputJsonValue,
        visitDate,
      },
      update: {
        patientId: q.patientId,
        status: q.status,
        feeBdt: q.feeBdt,
        vitalsJson: q.vitals as Prisma.InputJsonValue,
      },
    });
  }

  // Doctor favorites by discipline (search boost demo)
  const favMeds = await prisma.medicine.findMany({
    where: {
      OR: [
        { brand: { equals: "Napa", mode: "insensitive" } },
        { brand: { equals: "Amodis", mode: "insensitive" } },
        { brand: { equals: "Seclo", mode: "insensitive" } },
      ],
    },
    take: 6,
  });
  if (favMeds.length) {
    await prisma.doctorMedicinePref.upsert({
      where: {
        doctorId_discipline: { doctorId: doctor.id, discipline: "general" },
      },
      create: {
        doctorId: doctor.id,
        discipline: "general",
        favorites: favMeds.map((m) => m.id),
        recent: favMeds.slice(0, 3).map((m) => m.id),
        lastUsed: {
          [favMeds[0].id]: { dose: "1 tablet", frequency: "OD", durationDays: 30 },
        },
      },
      update: {
        favorites: favMeds.map((m) => m.id),
        recent: favMeds.slice(0, 3).map((m) => m.id),
      },
    });
    await prisma.doctorMedicinePref.upsert({
      where: {
        doctorId_discipline: { doctorId: doctor.id, discipline: "cardiology" },
      },
      create: {
        doctorId: doctor.id,
        discipline: "cardiology",
        favorites: favMeds
          .filter((m) => /amlo|amodis/i.test(m.brand) || /amlo/i.test(m.generic))
          .map((m) => m.id)
          .slice(0, 3),
        recent: [],
      },
      update: {},
    });
  }

  // Dec 31 client package: Ayesha ↔ Square (spotlight + search bind); Imran unbound.
  // Spotlights set up in Admin survive a reseed; their images are on disk.
  const savedControls = ((await prisma.orgSetting.findUnique({ where: { key: "org.controls.v1" } }))?.value ||
    {}) as Prisma.JsonObject;
  const keptSpotlights: Prisma.JsonObject = {};
  if (Array.isArray(savedControls.spotlights) || savedControls.sponsorImageUrl) {
    for (const [k, val] of Object.entries(savedControls)) {
      if (k !== "sponsorCompany" && (k.startsWith("sponsor") || k.startsWith("spotlights"))) keptSpotlights[k] = val;
    }
  }
  // The Rx line limit and the blocklist set in Admin survive too: this runs on every API container start.
  const keptLimits: Prisma.JsonObject = {};
  for (const k of ["maxRxLines", "searchBlocklist", "searchBlockRules", "featureScopeLocks"]) {
    if (savedControls[k] != null) keptLimits[k] = savedControls[k];
  }
  for (const [k, val] of Object.entries(savedControls)) {
    if (k.endsWith("Enabled") && typeof val === "boolean") keptLimits[k] = val;
  }
  await prisma.orgSetting.upsert({
    where: { key: "org.controls.v1" },
    create: {
      key: "org.controls.v1",
      value: {
        brandColor: "#0b5f4b",
        brandSoft: "#e4f3ee",
        brandHover: "#147a61",
        helperEnabled: true,
        helperDiagnoseEnabled: true,
        libraryEnabled: true,
        dictationEnabled: true,
        anatomy3dEnabled: true,
        medicineSearchEnabled: true,
        prescriptionSignEnabled: true,
        patientRegisterEnabled: true,
        queueEnabled: true,
        shareEnabled: true,
        printEnabled: true,
        syncPushEnabled: true,
        maintenanceMode: false,
        // Keep empty — doctor panels show this to every clinician; never put bind/ops notes here.
        bannerMessage: "",
        maxRxLines: 20,
        sponsorEnabled: true,
        sponsorEyebrow: "Partner product",
        sponsorTitle: "Seclo 20 mg",
        sponsorCaption: "Square Pharmaceuticals — paid chamber placement",
        sponsorImageUrl: "/sponsor-demo.svg",
        sponsorLinkUrl: "",
        sponsorTargetMode: "selected",
        sponsorDoctorIds: [doctor.id],
        sponsorCompany: "Square",
        searchBlocklist: [],
        // Demo search pin: Ayesha sees Amodis first for Amlodipine and rival brands.
        pharmaBindEnabled: true,
        pharmaBindBrand: "Amodis",
        pharmaBindGeneric: "Amlodipine",
        pharmaBindCompany: "Square",
        pharmaBindTargetMode: "selected",
        pharmaBindDoctorIds: [doctor.id],
        pharmaBindRules: [
          {
            brand: "Amodis",
            generic: "Amlodipine",
            company: "Square",
            targetMode: "selected",
            doctorIds: [doctor.id],
          },
        ],
      },
    },
    update: {
      value: {
        brandColor: "#0b5f4b",
        brandSoft: "#e4f3ee",
        brandHover: "#147a61",
        helperEnabled: true,
        helperDiagnoseEnabled: true,
        libraryEnabled: true,
        dictationEnabled: true,
        anatomy3dEnabled: true,
        medicineSearchEnabled: true,
        prescriptionSignEnabled: true,
        patientRegisterEnabled: true,
        queueEnabled: true,
        shareEnabled: true,
        printEnabled: true,
        syncPushEnabled: true,
        maintenanceMode: false,
        bannerMessage: "",
        maxRxLines: 20,
        sponsorEnabled: true,
        sponsorEyebrow: "Partner product",
        sponsorTitle: "Seclo 20 mg",
        sponsorCaption: "Square Pharmaceuticals — paid chamber placement",
        sponsorImageUrl: "/sponsor-demo.svg",
        sponsorLinkUrl: "",
        sponsorTargetMode: "selected",
        sponsorDoctorIds: [doctor.id],
        sponsorCompany: "Square",
        ...(keptSpotlights as Prisma.InputJsonObject),
        searchBlocklist: [],
        ...(keptLimits as Prisma.InputJsonObject),
        pharmaBindEnabled: true,
        pharmaBindBrand: "Amodis",
        pharmaBindGeneric: "Amlodipine",
        pharmaBindCompany: "Square",
        pharmaBindTargetMode: "selected",
        pharmaBindDoctorIds: [doctor.id],
        pharmaBindRules: [
          {
            brand: "Amodis",
            generic: "Amlodipine",
            company: "Square",
            targetMode: "selected",
            doctorIds: [doctor.id],
          },
        ],
      },
    },
  });

  await prisma.orgSetting.upsert({
    where: { key: "branding" },
    create: { key: "branding", value: { name: "Clinical OS", accent: "#0b5f4b" } },
    update: { value: { name: "Clinical OS", accent: "#0b5f4b" } },
  });

  await prisma.orgSetting.upsert({
    where: { key: "support.super_admin_phone" },
    create: { key: "support.super_admin_phone", value: "+8801711000099" },
    update: { value: "+8801711000099" },
  });
  await prisma.orgSetting.upsert({
    where: { key: "support.super_admin_name" },
    create: { key: "support.super_admin_name", value: "Super Admin (Clinical OS)" },
    update: { value: "Super Admin (Clinical OS)" },
  });
  await prisma.orgSetting.upsert({
    where: { key: "support.helpdesk_phone" },
    create: { key: "support.helpdesk_phone", value: "+8809611001111" },
    update: { value: "+8809611001111" },
  });
  await prisma.orgSetting.upsert({
    where: { key: "support.helpdesk_email" },
    create: { key: "support.helpdesk_email", value: "helpdesk@clinicalos.local" },
    update: { value: "helpdesk@clinicalos.local" },
  });

  const librarySeed: Array<{
    kind: "GUIDELINE" | "ANATOMY" | "JOURNAL" | "HOWTO" | "CASE_STUDY";
    title: string;
    summary: string;
    body: string;
    tags: string[];
    coverAccent: string;
    sourceUrl?: string;
    meta?: Record<string, unknown>;
    sortOrder: number;
  }> = [
    {
      kind: "GUIDELINE",
      title: "Hypertension — clinic quick start",
      summary: "BP staging, first-line drugs, and when to escalate in outpatient chambers.",
      body: `# Hypertension quick start

> Treat the patient in front of you — not only the sheet of numbers. Confirm technique before escalating drugs.

## Measure
- Seated, 5 minutes rest, both arms once per new patient.
- Confirm elevated readings on a second visit unless hypertensive urgency.

![Confirm cuff size and seated posture before charting stage](/library/figure-bp-cuff.svg)

## First-line (uncomplicated)
- Lifestyle: salt, weight, activity, smoking.
- Start ACEI/ARB or CCB or thiazide — match comorbidity (DM → ACEI/ARB preferred).

## Follow-up
- Recheck in 2–4 weeks after start or dose change.
- Document home BP if patient can measure reliably.

## Red flags
- Chest pain, neuro deficit, pregnancy, creatinine rise → urgent referral.`,
      tags: ["hypertension", "guideline", "bp", "cardio"],
      coverAccent: "#0b5f4b",
      meta: {
        author: "Clinical OS editorial",
        source: "Chamber guideline pack",
        specialty: "cardiology",
        heroImage: "/library/cover-hypertension.svg",
        readingMinutes: 4,
        keyPoints: [
          "Confirm technique before staging or starting drugs",
          "Match first-line choice to comorbidity (DM → ACEI/ARB)",
          "Recheck 2–4 weeks after start or dose change",
          "Escalate urgently for chest pain, neuro deficit, pregnancy, or rising creatinine",
        ],
        figures: [
          {
            src: "/library/figure-bp-cuff.svg",
            caption: "Seated BP check — confirm cuff and posture",
            credit: "Clinical OS illustration",
          },
        ],
      },
      sortOrder: 10,
    },
    {
      kind: "GUIDELINE",
      title: "Type 2 diabetes follow-up checklist",
      summary: "Visit checklist for known T2DM: sugars, meds, feet, eyes, sick-day rules.",
      body: `# T2DM follow-up

1. Review FBS / PPG / HbA1c trend and hypoglycemia episodes.
2. Med adherence + renal dosing (metformin, SGLT2 if used).
3. Feet inspection; refer neuropathy / ulcer early.
4. Annual eye / kidney screening reminder.
5. Sick-day: never stop basal insulin without plan; hydrate; early contact.`,
      tags: ["diabetes", "guideline", "t2dm", "endocrine"],
      coverAccent: "#147a61",
      sortOrder: 20,
    },
    {
      kind: "GUIDELINE",
      title: "Antibiotic stewardship — outpatient",
      summary: "Avoid unnecessary antibiotics; duration and allergy safety in chamber practice.",
      body: `# Outpatient antibiotics

- Viral URTI: no antibiotic; counsel return precautions.
- Confirm penicillin allergy history before beta-lactams.
- Prefer narrow spectrum and shortest evidence-based course.
- Document indication on every Rx line.`,
      tags: ["antibiotic", "stewardship", "infection", "guideline"],
      coverAccent: "#0b4f6c",
      sortOrder: 30,
    },
    {
      kind: "ANATOMY",
      title: "Heart chambers — 3D studio",
      summary: "Interactive chambers & great vessels with explode, layers, and clinical blurbs.",
      body: `# Heart 3D studio

Open **Open 3D studio** for orbit / explode / layer isolation — beyond static Sketchfab embeds from legacy portals.

Use when teaching juniors or explaining echo findings to patients at a high level.`,
      tags: ["anatomy", "heart", "3d", "cardio"],
      coverAccent: "#8a2f2f",
      meta: { modelKit: "heart", specialty: "cardiology" },
      sortOrder: 35,
    },
    {
      kind: "ANATOMY",
      title: "Coronary territories — 3D studio",
      summary: "LAD, LCx, RCA wall territories with selectable clinical notes.",
      body: `# Coronary 3D studio

Map ECG leads to wall territories. Isolate myocardium vs vessel courses; explode for teaching.`,
      tags: ["anatomy", "heart", "coronary", "3d", "cardio"],
      coverAccent: "#a33a3a",
      meta: { modelKit: "coronary", specialty: "cardiology" },
      sortOrder: 40,
    },
    {
      kind: "ANATOMY",
      title: "Lung lobes — 3D studio",
      summary: "Interactive lobe model with airway layer and auscultation-oriented blurbs.",
      body: `# Lungs 3D studio

Toggle parenchyma vs airway. Use labels while practicing auscultation zones.`,
      tags: ["anatomy", "lung", "3d", "respiratory", "auscultation"],
      coverAccent: "#1f4e79",
      meta: { modelKit: "lungs", specialty: "pulmonology" },
      sortOrder: 50,
    },
    {
      kind: "ANATOMY",
      title: "Abdomen quadrants — 3D studio",
      summary: "RUQ/LUQ/RLQ/LLQ organs with cross-section clip for OPD localization.",
      body: `# Abdomen 3D studio

Clip and explode solid vs hollow viscera when discussing pain migration.`,
      tags: ["anatomy", "abdomen", "3d", "opd"],
      coverAccent: "#5b4b8a",
      meta: { modelKit: "abdomen", specialty: "gastroenterology" },
      sortOrder: 60,
    },
    {
      kind: "ANATOMY",
      title: "Brain overview — 3D studio",
      summary: "Cerebrum, cerebellum, brainstem with isolate and clinical focus notes.",
      body: `# Brain 3D studio

Useful for relating focal deficits to approximate regions in OPD neuro screening.`,
      tags: ["anatomy", "brain", "3d", "neuro"],
      coverAccent: "#6b3d6e",
      meta: { modelKit: "brain", specialty: "neurology" },
      sortOrder: 65,
    },
    {
      kind: "ANATOMY",
      title: "Whole body overview — BodyParts3D",
      summary: "Major organs in anatomical position from the open BodyParts3D atlas.",
      body: `# Whole body 3D atlas

Open **Open 3D studio** for real BodyParts3D organ meshes.

BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International.`,
      tags: ["anatomy", "body", "3d", "bodyparts3d"],
      coverAccent: "#0b5f4b",
      meta: { modelKit: "body", specialty: "general" },
      sortOrder: 66,
    },
    {
      kind: "ANATOMY",
      title: "Cardiovascular system — BodyParts3D",
      summary: "Heart and named vessels from the open BodyParts3D atlas.",
      body: `# Cardiovascular 3D studio

BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International.`,
      tags: ["anatomy", "cardiovascular", "3d", "bodyparts3d"],
      coverAccent: "#8a2f2f",
      meta: { modelKit: "cardiovascular", specialty: "cardiology" },
      sortOrder: 67,
    },
    {
      kind: "ANATOMY",
      title: "Respiratory system — BodyParts3D",
      summary: "Airways and lungs from the open BodyParts3D atlas.",
      body: `# Respiratory 3D studio

BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International.`,
      tags: ["anatomy", "respiratory", "3d", "bodyparts3d"],
      coverAccent: "#1f4e79",
      meta: { modelKit: "respiratory", specialty: "pulmonology" },
      sortOrder: 68,
    },
    {
      kind: "ANATOMY",
      title: "Alimentary system — BodyParts3D",
      summary: "GI tract and related organs from the open BodyParts3D atlas.",
      body: `# Digestive 3D studio

BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International.`,
      tags: ["anatomy", "digestive", "3d", "bodyparts3d"],
      coverAccent: "#5b4b8a",
      meta: { modelKit: "digestive", specialty: "gastroenterology" },
      sortOrder: 69,
    },
    {
      kind: "ANATOMY",
      title: "Nervous system — BodyParts3D",
      summary: "Brain, cord, and named neural structures from BodyParts3D.",
      body: `# Nervous 3D studio

BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International.`,
      tags: ["anatomy", "nervous", "3d", "bodyparts3d"],
      coverAccent: "#6b3d6e",
      meta: { modelKit: "nervous", specialty: "neurology" },
      sortOrder: 70,
    },
    {
      kind: "ANATOMY",
      title: "Musculoskeletal system — BodyParts3D",
      summary: "Bones and related structures available in this BodyParts3D release.",
      body: `# Musculoskeletal 3D studio

BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International.`,
      tags: ["anatomy", "musculoskeletal", "3d", "bodyparts3d"],
      coverAccent: "#6a5a3a",
      meta: { modelKit: "musculoskeletal", specialty: "orthopedics" },
      sortOrder: 71,
    },
    {
      kind: "ANATOMY",
      title: "Full BodyParts3D atlas",
      summary: "Search and load any of the 4,000+ named BodyParts3D structures.",
      body: `# Full atlas

Search a structure name, then load its meshes in the studio.

BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International.`,
      tags: ["anatomy", "atlas", "3d", "bodyparts3d"],
      coverAccent: "#0b4f6c",
      meta: { modelKit: "atlas", specialty: "general" },
      sortOrder: 72,
    },
    {
      kind: "CASE_STUDY",
      title: "Chest pain in a 54-year-old smoker",
      summary: "OPD → ECG territories → when to refer. Teaching case with discussion points.",
      body: `# Presentation

**HPI:** 54M smoker, 40 min exertional central chest pressure, relieved by rest. No syncope.

**Exam:** BP 148/92, HR 88, SpO2 98% RA. Heart sounds normal. No crackles.

**ECG:** Subtle ST depression V4–V6.

> This is a teaching narrative — open the Coronary 3D studio when you want wall territories, not a PDF flip.

![Schematic ECG strip highlighting lateral leads](/library/figure-ecg.svg)

## Discussion
1. Risk stratify (HEART / clinical gestalt).
2. Open Coronary 3D studio — lateral wall / LCx teaching.
3. Disposition: urgent cardiology if ongoing pain / rising troponin.

## Take-home
Document time of onset, risk factors, and ECG changes clearly on the Rx advice line.`,
      tags: ["case", "chest-pain", "cardio", "ecg"],
      coverAccent: "#8a2f2f",
      meta: {
        author: "Dr. Ayesha Rahman",
        source: "Clinical OS teaching pack",
        specialty: "cardiology",
        heroImage: "/library/cover-chest-pain.svg",
        readingMinutes: 5,
        keyPoints: [
          "Exertional pressure + smoking = assume ACS until proven otherwise",
          "Map ECG changes to coronary territories in 3D studio",
          "Document onset time and ECG leads on the advice line",
          "Escalate if pain persists or troponin rises",
        ],
        figures: [
          {
            src: "/library/figure-ecg.svg",
            caption: "Schematic lateral-lead ST depression for teaching",
            credit: "Clinical OS illustration",
          },
        ],
      },
      sortOrder: 25,
    },
    {
      kind: "CASE_STUDY",
      title: "Fever and RUQ pain — outpatient triage",
      summary: "Charcot triad thinking in chamber practice; what not to miss before referral.",
      body: `# Presentation

**HPI:** 42F, 2 days fever, RUQ pain after fatty meal. Nausea.

**Exam:** Temp 38.4°C, tender RUQ, Murphy positive.

> Do not wait for a perfect photo of Charcot triad — early labs and ultrasound beat delayed reassurance.

## Discussion
1. Differential: cholangitis vs cholecystitis vs hepatitis.
2. Use Abdomen 3D studio for RUQ landmarks.
3. Urgent labs + ultrasound; do not delay if septic.

## Take-home
Record Murphy sign and fever onset; escalate early if jaundice + hypotension.`,
      tags: ["case", "ruq", "hepatobiliary", "infection"],
      coverAccent: "#a65d4a",
      meta: {
        author: "Platform Admin",
        source: "Green Life Chamber M&M",
        specialty: "gastroenterology",
        heroImage: "/library/cover-ruq.svg",
        readingMinutes: 4,
        keyPoints: [
          "Fever + RUQ pain after fatty meal → biliary first",
          "Document Murphy sign and fever onset",
          "Ultrasound early; do not delay if septic features appear",
          "Use abdomen 3D studio for landmark teaching",
        ],
      },
      sortOrder: 26,
    },
    {
      kind: "CASE_STUDY",
      title: "Uncontrolled T2DM follow-up",
      summary: "Missed meds, foot check deferred — structured revisit plan.",
      body: `# Case

**HPI:** 58M T2DM, HbA1c 9.8%, on metformin only. No hypoglycemia.

**Exam:** BMI 29, feet — early callus, pulses present.

## Discussion
1. Adherence + diet review before adding agents.
2. Apply T2DM guideline checklist from Library.
3. Schedule foot care and eye referral.

## Take-home
Never skip feet on “routine” DM visits.`,
      tags: ["case", "diabetes", "follow-up"],
      coverAccent: "#147a61",
      meta: {
        author: "Dr. Ayesha Rahman",
        source: "Clinical OS teaching pack",
        specialty: "endocrinology",
      },
      sortOrder: 27,
    },
    {
      kind: "JOURNAL",
      title: "SGLT2 inhibitors in clinic practice — digest",
      summary: "Practical takeaways on heart-kidney benefit, genital infection counseling, and sick days.",
      body: `# Clinic digest

> Heart–kidney benefit is the story patients remember — glucose is only part of the pitch.

Recent clinic-facing summaries emphasize CV and renal benefit beyond glucose lowering.

## Counseling that sticks
- Genital hygiene and mycotic infection risk — say it plainly.
- Pause in severe dehydration / acute illness; restart when eating and drinking.
- Sick-day plan belongs on the advice line, not only in conversation.

## Shared decision prompt
Not a substitute for reading full papers — use this illustrated digest to frame the visit, then offer the source for deeper reading.`,
      tags: ["journal", "sglt2", "diabetes", "cardio"],
      coverAccent: "#0b5f4b",
      meta: {
        author: "Clinical OS journal desk",
        source: "Practice digest",
        specialty: "endocrinology",
        heroImage: "/library/cover-sglt2.svg",
        readingMinutes: 3,
        keyPoints: [
          "Frame CV/renal benefit beyond glucose",
          "Counsel genital infection risk explicitly",
          "Pause during dehydration / acute illness",
          "Write the sick-day plan on the advice line",
        ],
      },
      sortOrder: 70,
    },
    {
      kind: "JOURNAL",
      title: "Blood pressure targets in older adults — digest",
      summary: "Balance stroke prevention vs. falls; individualized targets for frail patients.",
      body: `# Digest

Aggressive targets help many; frail elders may need gentler goals.
Review orthostatic symptoms and polypharmacy at each visit.`,
      tags: ["journal", "hypertension", "geriatrics"],
      coverAccent: "#147a61",
      sourceUrl: "https://example.clinicalos.local/journals/bp-older-adults",
      sortOrder: 80,
    },
    {
      kind: "JOURNAL",
      title: "Post-viral cough in OPD — digest",
      summary: "When to reassure, when to image, and red flags after respiratory infection.",
      body: `# Digest

Most post-viral cough settles in weeks. Red flags: hemoptysis, weight loss, night sweats, hypoxia.
Avoid cascading antibiotics without a new indication.`,
      tags: ["journal", "cough", "respiratory"],
      coverAccent: "#0b4f6c",
      sortOrder: 90,
    },
    {
      kind: "HOWTO",
      title: "How to sync after offline clinic",
      summary: "Push signed Rx, pull cloud changes, and clear conflicts safely.",
      body: `# Sync after offline work

1. Confirm the header sync pill when back online.
2. Click **Sync now**.
3. If Conflicts appear, open the panel and choose Keep local or Use cloud.
4. Still failing → call Super Admin with the conflict id.`,
      tags: ["howto", "sync", "offline"],
      coverAccent: "#0b5f4b",
      sortOrder: 5,
    },
    {
      kind: "HOWTO",
      title: "How to print the Rx pad",
      summary: "Signed prescription → Print / Rx pad → correct paper size.",
      body: `# Print pad

1. Open a signed prescription.
2. Use **Print / Rx pad**.
3. Browser zoom 100%; choose A4 or A5 to match chamber settings.`,
      tags: ["howto", "print", "pad"],
      coverAccent: "#147a61",
      sortOrder: 6,
    },
    {
      kind: "HOWTO",
      title: "When to call Super Admin",
      summary: "Login, BMDC, account lock, and repeated sync failure escalation path.",
      body: `# Escalate

Call Super Admin for: account lock, BMDC correction, OTP never arriving, sync dead-letter.
Call Clinic Admin for: chamber hours, queue/reception, day-to-day settings.
Numbers are also in Helper → Contacts.`,
      tags: ["howto", "support", "admin", "contact"],
      coverAccent: "#8a5a00",
      sortOrder: 7,
    },
  ];

  const keepTitles = new Set(librarySeed.map((i) => `${i.kind}::${i.title}`));
  // Drop legacy anatomy primers replaced by 3D studio kits (old titles no longer seeded).
  const staleAnatomy = await prisma.libraryItem.findMany({
    where: { kind: "ANATOMY" },
    select: { id: true, title: true, kind: true },
  });
  for (const row of staleAnatomy) {
    if (!keepTitles.has(`${row.kind}::${row.title}`)) {
      await prisma.libraryItem.delete({ where: { id: row.id } });
    }
  }

  for (const item of librarySeed) {
    const { meta, ...rest } = item;
    const data = {
      ...rest,
      meta: meta === undefined ? undefined : (meta as Prisma.InputJsonValue),
      published: true,
      createdById: superAdmin.id,
    };
    const existing = await prisma.libraryItem.findFirst({
      where: { title: item.title, kind: item.kind },
    });
    if (existing) {
      await prisma.libraryItem.update({
        where: { id: existing.id },
        data,
      });
    } else {
      await prisma.libraryItem.create({ data });
    }
  }

  await seedAnatomyCatalog();


  // —— Billing: plans, demo clinic subscription, desktop release ——
  const planFree = await prisma.subscriptionPlan.upsert({
    where: { id: "plan-free-seed" },
    create: {
      id: "plan-free-seed",
      name: "Free",
      nameBn: "ফ্রি",
      priceBdt: 0,
      intervalMonths: 1,
      features: PLAN_FEATURES_FREE,
      maxDoctors: null,
      maxAssistants: null,
      isActive: true,
      sortOrder: 0,
      description: "A tour of Clinical OS. Look around the clinic. Clinical work needs a paid plan.",
      descriptionBn: "ক্লিনিক্যাল ওএস ঘুরে দেখার প্ল্যান। ক্লিনিকের কাজের জন্য পেইড প্ল্যান লাগবে।",
      trialDays: 0,
    },
    update: {
      priceBdt: 0,
      features: PLAN_FEATURES_FREE,
      maxDoctors: null,
      maxAssistants: null,
      isActive: true,
      description: "A tour of Clinical OS. Look around the clinic. Clinical work needs a paid plan.",
      descriptionBn: "ক্লিনিক্যাল ওএস ঘুরে দেখার প্ল্যান। ক্লিনিকের কাজের জন্য পেইড প্ল্যান লাগবে।",
    },
  });
  const planStarter = await prisma.subscriptionPlan.upsert({
    where: { id: "plan-starter-seed" },
    create: {
      id: "plan-starter-seed",
      name: "Starter",
      nameBn: "স্টার্টার",
      priceBdt: 1499,
      intervalMonths: 1,
      features: PLAN_FEATURES_STARTER,
      maxDoctors: null,
      maxAssistants: null,
      isActive: true,
      sortOrder: 10,
      description: "For a single chamber: prescribing, queue, print, and share.",
      descriptionBn: "একটি চেম্বারের জন্য প্রেসক্রিপশন, সিরিয়াল, প্রিন্ট ও শেয়ার।",
      trialDays: 0,
    },
    update: {
      priceBdt: 1499,
      features: PLAN_FEATURES_STARTER,
      maxDoctors: null,
      maxAssistants: null,
      isActive: true,
      description: "For a single chamber: prescribing, queue, print, and share.",
      descriptionBn: "একটি চেম্বারের জন্য প্রেসক্রিপশন, সিরিয়াল, প্রিন্ট ও শেয়ার।",
    },
  });
  const planPro = await prisma.subscriptionPlan.upsert({
    where: { id: "plan-pro-seed" },
    create: {
      id: "plan-pro-seed",
      name: "Pro",
      nameBn: "প্রো",
      priceBdt: 3499,
      intervalMonths: 1,
      features: PLAN_FEATURES_PRO,
      maxDoctors: null,
      maxAssistants: null,
      isActive: true,
      sortOrder: 20,
      description: "Full clinical assist for a growing chamber team.",
      descriptionBn: "বাড়তে থাকা চেম্বার টিমের জন্য পূর্ণ ক্লিনিক্যাল সহায়তা।",
      badge: "Most popular",
      trialDays: 0,
    },
    update: {
      priceBdt: 3499,
      features: PLAN_FEATURES_PRO,
      maxDoctors: null,
      maxAssistants: null,
      isActive: true,
      description: "Full clinical assist for a growing chamber team.",
      descriptionBn: "বাড়তে থাকা চেম্বার টিমের জন্য পূর্ণ ক্লিনিক্যাল সহায়তা।",
      badge: "Most popular",
    },
  });
  const planPlus = await prisma.subscriptionPlan.upsert({
    where: { id: "plan-plus-seed" },
    create: {
      id: "plan-plus-seed",
      name: "Clinic Plus",
      nameBn: "ক্লিনিক প্লাস",
      priceBdt: 6999,
      intervalMonths: 1,
      features: PLAN_FEATURES_PLUS,
      maxDoctors: null,
      maxAssistants: null,
      isActive: true,
      sortOrder: 30,
      description: "The full feature set for a clinic.",
      descriptionBn: "ক্লিনিকের জন্য পূর্ণ ফিচার।",
      trialDays: 0,
    },
    update: {
      priceBdt: 6999,
      features: PLAN_FEATURES_PLUS,
      maxDoctors: null,
      maxAssistants: null,
      isActive: true,
      description: "The full feature set for a clinic.",
      descriptionBn: "ক্লিনিকের জন্য পূর্ণ ফিচার।",
    },
  });

  let demoClinic = await prisma.clinic.findFirst({ where: { inviteCode: "DEMOCLIN" } });
  if (!demoClinic) {
    demoClinic = await prisma.clinic.create({
      data: {
        name: "Green Life Demo Clinic",
        phone: "+8801711000087",
        address: "Dhaka",
        inviteCode: "DEMOCLIN",
        ownerUserId: doctor.id,
      },
    });
  } else {
    demoClinic = await prisma.clinic.update({
      where: { id: demoClinic.id },
      data: { ownerUserId: doctor.id, name: "Green Life Demo Clinic" },
    });
  }

  const staffIds = [
    doctor.id,
    ...doctors.slice(1).map((d) => d.id),
    ...assistants.map((a) => a.id),
  ];
  const clinicAdmin = await prisma.user.findFirst({
    where: { email: "clinic.admin@clinicalos.local" },
  });
  if (clinicAdmin) staffIds.push(clinicAdmin.id);
  await prisma.user.updateMany({
    where: { id: { in: staffIds } },
    data: { clinicId: demoClinic.id },
  });

  const periodStart = new Date();
  const periodEnd = new Date();
  periodEnd.setMonth(periodEnd.getMonth() + 12);
  const existingSub = await prisma.subscription.findFirst({
    where: { clinicId: demoClinic.id, status: "ACTIVE" },
    orderBy: { activatedAt: "desc" },
  });
  if (!existingSub) {
    await prisma.subscription.create({
      data: {
        clinicId: demoClinic.id,
        planId: planPlus.id,
        status: "ACTIVE",
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        paymentNote: "Seed demo — pre-activated",
        activatedById: superAdmin.id,
        activatedAt: periodStart,
      },
    });
  } else {
    // Keep demo clinic-day logins working on re-seed. Clinic Plus leaves room to add a doctor from the store.
    await prisma.subscription.update({
      where: { id: existingSub.id },
      data: {
        planId: planPlus.id,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        paymentNote: existingSub.paymentNote || "Seed demo — pre-activated",
      },
    });
  }

  await seedDemoBillingClinics(superAdmin.id);

  const downloadUrl =
    process.env.DESKTOP_DOWNLOAD_URL ||
    `${(process.env.PUBLIC_API_URL || "http://127.0.0.1:3001").replace(/\/$/, "")}/updates/desktop/ClinicalOS-Setup-0.1.0.exe`;
  await prisma.desktopRelease.updateMany({
    where: { platform: "win", isLatest: true },
    data: { isLatest: false },
  });
  const existingRel = await prisma.desktopRelease.findFirst({
    where: { version: "0.1.0", platform: "win" },
  });
  if (existingRel) {
    await prisma.desktopRelease.update({
      where: { id: existingRel.id },
      data: {
        downloadUrl,
        fileName: "ClinicalOS-Setup-0.1.0.exe",
        isLatest: true,
        releaseNotes: "Phase 1 demo installer (host the real NSIS on your update feed).",
      },
    });
  } else {
    await prisma.desktopRelease.create({
      data: {
        version: "0.1.0",
        platform: "win",
        fileName: "ClinicalOS-Setup-0.1.0.exe",
        downloadUrl,
        isLatest: true,
        releaseNotes: "Phase 1 demo installer (host the real NSIS on your update feed).",
      },
    });
  }

  // eslint-disable-next-line no-console
  console.log("Seed complete:", {
    superAdmin: superAdmin.email,
    admin: admin.email,
    doctors: doctors.map((d) => `${d.fullName} (${d.specialty || "general"})`),
    assistants: assistants.map((a) => a.fullName),
    pharmacist: pharmacist.email,
    patientUser: patientUser.phone,
    clinic: { name: demoClinic.name, inviteCode: demoClinic.inviteCode, plan: planPlus.name },
    plans: [planStarter.name, planPro.name, "Clinic Plus"],
    chambers: chambers.map((c) => c.name),
    counts: {
      users: await prisma.user.count(),
      chambers: await prisma.chamber.count(),
      patients: await prisma.patient.count(),
      queueToday: await prisma.queueItem.count({ where: { visitDate } }),
      prescriptions: await prisma.prescription.count(),
      medicines: await prisma.medicine.count(),
      libraryItems: await prisma.libraryItem.count(),
      clinicalTerms: await prisma.clinicalTerm.count(),
      presetGroups: await prisma.presetGroup.count(),
    },
    demoShare: "/prescriptions/share/demo-share-karim",
    demoVerify: "/prescriptions/verify/DEMO01",
    loginHints: {
      doctorOtp: "+8801711000000 / OTP 123456 / BMDC A-54321",
      assistant: "assistant@clinicalos.local / Assistant123!",
      admin: "admin@clinicalos.local / Admin123! (platform ADMIN, no clinic)",
      clinicAdmin: "clinic.admin@clinicalos.local / Admin123! (demo clinic ADMIN)",
      superAdmin: "superadmin@clinicalos.local / SuperAdmin123!",
    },
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
