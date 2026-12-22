import { PrismaService } from "../prisma/prisma.service";
import {
  findingsToPlainReport,
  translateTechnicalText,
  type PlainFinding,
} from "./plain-english";

export type DiagnoseInput = {
  doctorName: string;
  errorSnippet?: string;
  clientFindings?: string[];
  message?: string;
};

export type DiagnoseResult = {
  content: string;
  findings: PlainFinding[];
  steps: string[];
  suggestions: string[];
  checks: Array<{ name: string; ok: boolean; detail: string }>;
};

async function checkDatabase(prisma: PrismaService): Promise<{
  findings: PlainFinding[];
  checks: DiagnoseResult["checks"];
  rawHints: string[];
}> {
  const findings: PlainFinding[] = [];
  const checks: DiagnoseResult["checks"] = [];
  const rawHints: string[] = [];

  try {
    await prisma.$queryRaw`SELECT 1`;
    checks.push({ name: "Database connection", ok: true, detail: "Reachable" });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    rawHints.push(msg);
    findings.push(...translateTechnicalText(msg));
    checks.push({ name: "Database connection", ok: false, detail: "Unreachable" });
    return { findings, checks, rawHints };
  }

  try {
    const rows = await prisma.$queryRaw<
      Array<{ migration_name: string; finished_at: Date | null; rolled_back_at: Date | null }>
    >`SELECT migration_name, finished_at, rolled_back_at FROM "_prisma_migrations" ORDER BY started_at DESC LIMIT 12`;

    const unfinished = rows.filter((r) => !r.finished_at && !r.rolled_back_at);
    if (!rows.length) {
      rawHints.push("migration table empty");
      findings.push(...translateTechnicalText("migration schema drift"));
      checks.push({
        name: "Database migrations",
        ok: false,
        detail: "No migration history — database may never have been set up",
      });
    } else if (unfinished.length) {
      rawHints.push(`migration unfinished: ${unfinished.map((u) => u.migration_name).join(", ")}`);
      findings.push(...translateTechnicalText("prisma migrate failed unfinished migration P3009"));
      checks.push({
        name: "Database migrations",
        ok: false,
        detail: `Incomplete: ${unfinished[0].migration_name}`,
      });
    } else {
      checks.push({
        name: "Database migrations",
        ok: true,
        detail: `Latest applied: ${rows[0].migration_name}`,
      });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    rawHints.push(msg);
    if (/does not exist|_prisma_migrations/i.test(msg)) {
      findings.push(...translateTechnicalText("migration _prisma_migrations does not exist"));
      checks.push({
        name: "Database migrations",
        ok: false,
        detail: "Migration history missing — run database setup",
      });
    } else {
      findings.push(...translateTechnicalText(msg));
      checks.push({ name: "Database migrations", ok: false, detail: "Could not read migration history" });
    }
  }

  try {
    await prisma.user.findFirst({ select: { id: true } });
    checks.push({
      name: "Core tables",
      ok: true,
      detail: "Users table OK",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    rawHints.push(msg);
    findings.push(...translateTechnicalText(`migration ${msg}`));
    checks.push({
      name: "Core tables",
      ok: false,
      detail: "Main tables missing — likely need migrations",
    });
  }

  return { findings, checks, rawHints };
}

function dedupeFindings(list: PlainFinding[]): PlainFinding[] {
  const seen = new Set<string>();
  const out: PlainFinding[] = [];
  for (const f of list) {
    if (seen.has(f.code)) continue;
    seen.add(f.code);
    out.push(f);
  }
  return out;
}

export async function runSystemDiagnose(
  prisma: PrismaService,
  input: DiagnoseInput
): Promise<DiagnoseResult> {
  const blob = [input.message, input.errorSnippet, ...(input.clientFindings || [])]
    .filter(Boolean)
    .join("\n");

  let findings = translateTechnicalText(blob);
  // If only "unknown" from empty/generic text, clear and rely on live checks
  if (!blob.trim() || (findings.length === 1 && findings[0].code === "unknown" && !input.errorSnippet)) {
    findings = [];
  }

  const db = await checkDatabase(prisma);
  findings = dedupeFindings([...findings, ...db.findings]);

  const extras = [
    ...(input.clientFindings || []),
    ...db.checks.filter((c) => !c.ok).map((c) => `${c.name}: ${c.detail}`),
  ];

  // Healthy path
  if (!findings.length && db.checks.every((c) => c.ok)) {
    findings.push({
      code: "healthy",
      title: "Core systems look healthy",
      plain:
        "The clinic database is reachable and migrations look applied. If a button still fails, it is likely a one-off network blip or a stale login.",
      whatToDo: "Retry the action, tap Sync now, or sign in again with a fresh OTP if the session feels stuck.",
      severity: "ok",
    });
  }

  const report = findingsToPlainReport(input.doctorName || "Doctor", findings, extras.slice(0, 6));

  return {
    content: report.content,
    findings,
    steps: report.steps,
    suggestions: [
      "Run system check again",
      "Sync is stuck",
      "Who is Super Admin?",
      "OTP never arrives",
    ],
    checks: db.checks,
  };
}
