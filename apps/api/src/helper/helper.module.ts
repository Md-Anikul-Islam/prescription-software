import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Module,
  Post,
  Req,
  ServiceUnavailableException,
  UseGuards,
} from "@nestjs/common";
import { Transform, Type } from "class-transformer";
import { IsArray, IsIn, IsOptional, IsString, MinLength } from "class-validator";
import { Prisma, Role, User } from "@prisma/client";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { loadEffectiveOrgControls } from "../org/org.module";
import { PrismaService } from "../prisma/prisma.service";
import { findingsToPlainReport, translateTechnicalText } from "./plain-english";
import { runSystemDiagnose } from "./system-diagnose";

class AskHelperDto {
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(1, { message: "message must not be empty" })
  message!: string;

  @IsOptional()
  @IsIn(["text", "voice"])
  replyMode?: "text" | "voice";

  /** Raw red-banner / toast / console text for plain-English translation */
  @IsOptional()
  @IsString()
  errorSnippet?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @Type(() => String)
  clientFindings?: string[];
}

class DiagnoseHelperDto {
  @IsOptional()
  @IsIn(["text", "voice"])
  replyMode?: "text" | "voice";

  @IsOptional()
  @IsString()
  errorSnippet?: string;

  @IsOptional()
  @IsString()
  message?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @Type(() => String)
  clientFindings?: string[];
}

function firstNameFrom(fullName?: string | null): string {
  if (!fullName?.trim()) return "Doctor";
  const withoutTitle = fullName
    .trim()
    .replace(/^(dr|prof|professor|mr|mrs|ms)\.?\s+/i, "");
  const token = withoutTitle.split(/\s+/).find(Boolean);
  if (!token || /^(dr|prof)\.?$/i.test(token)) return "Doctor";
  return token;
}

const STOP = new Set([
  "the",
  "and",
  "for",
  "are",
  "but",
  "not",
  "you",
  "all",
  "can",
  "her",
  "was",
  "one",
  "our",
  "out",
  "day",
  "get",
  "has",
  "him",
  "his",
  "how",
  "man",
  "new",
  "now",
  "old",
  "see",
  "two",
  "way",
  "who",
  "boy",
  "did",
  "its",
  "let",
  "put",
  "say",
  "she",
  "too",
  "use",
  "what",
  "when",
  "with",
  "this",
  "that",
  "from",
  "have",
  "will",
  "your",
  "about",
  "into",
  "just",
  "like",
  "than",
  "them",
  "then",
  "there",
  "these",
  "want",
  "does",
  "please",
  "help",
  "need",
  "show",
  "tell",
  "give",
  "open",
]);

type ContactCard = {
  id: string;
  fullName: string;
  role: string;
  phone: string | null;
  email: string | null;
  label: string;
};

type LibraryHit = {
  id: string;
  title: string;
  kind: string;
  summary?: string;
};

type HelperMeta = {
  intent: string;
  contacts?: ContactCard[];
  libraryHits?: LibraryHit[];
  steps?: string[];
  suggestions?: string[];
  findings?: Array<{
    code: string;
    title: string;
    plain: string;
    whatToDo: string;
    severity: "ok" | "warn" | "bad";
  }>;
  checks?: Array<{ name: string; ok: boolean; detail: string }>;
};

@Controller("helper")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.DOCTOR, Role.SUPER_ADMIN, Role.ADMIN)
class HelperController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("contacts")
  async contacts(@Req() req: { user: User }) {
    return this.loadContacts(req.user);
  }

  @Get("history")
  async history(@Req() req: { user: User }) {
    return this.prisma.helperMessage.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: "asc" },
      take: 80,
    });
  }

  @Delete("history")
  async clearHistory(@Req() req: { user: User }) {
    await this.prisma.helperMessage.deleteMany({ where: { userId: req.user.id } });
    return { ok: true };
  }

  @Post("ask")
  async ask(@Req() req: { user: User }, @Body() dto: AskHelperDto) {
    const controls = await loadEffectiveOrgControls(this.prisma, req.user);
    if (!controls.helperEnabled) {
      throw new ServiceUnavailableException(
        "Clinical Support / Helper is locked by Super Admin or your clinic plan"
      );
    }
    const replyMode = dto.replyMode === "voice" ? "voice" : "text";
    const message = dto.message.trim();
    if (!message) throw new BadRequestException("message must not be empty");

    const answer = await this.buildAnswer(message, req.user, replyMode, {
      errorSnippet: dto.errorSnippet,
      clientFindings: dto.clientFindings,
    });

    return this.persistAndRespond(req.user, message, replyMode, answer);
  }

  /** Self-check: DB/migrations + translate client/server errors into plain English. */
  @Post("diagnose")
  async diagnose(@Req() req: { user: User }, @Body() dto: DiagnoseHelperDto) {
    const controls = await loadEffectiveOrgControls(this.prisma, req.user);
    if (!controls.helperEnabled || !controls.helperDiagnoseEnabled) {
      throw new ServiceUnavailableException(
        "System diagnose is locked by Super Admin or your clinic plan"
      );
    }
    const replyMode = dto.replyMode === "voice" ? "voice" : "text";
    const doctorName = firstNameFrom(req.user.fullName);
    const contacts = await this.loadContacts(req.user);
    const result = await runSystemDiagnose(this.prisma, {
      doctorName,
      errorSnippet: dto.errorSnippet,
      clientFindings: dto.clientFindings,
      message: dto.message || "Run a full system check",
    });

    const content = this.voiceTrim(
      `${result.content}\n\nPeople who can help:\n${this.contactLines(contacts, 2)}`,
      replyMode === "voice"
    );

    const answer = {
      content,
      meta: {
        intent: "diagnose",
        contacts,
        steps: result.steps,
        suggestions: result.suggestions,
        findings: result.findings,
        checks: result.checks,
        libraryHits: [] as LibraryHit[],
      } satisfies HelperMeta,
    };

    return this.persistAndRespond(
      req.user,
      dto.message?.trim() || "Diagnose my system",
      replyMode,
      answer
    );
  }

  private async persistAndRespond(
    user: User,
    message: string,
    replyMode: "text" | "voice",
    answer: { content: string; meta: HelperMeta }
  ) {
    const persistedMeta: Prisma.InputJsonValue = {
      intent: answer.meta.intent,
      steps: answer.meta.steps || [],
      suggestions: answer.meta.suggestions || [],
      findings: answer.meta.findings || [],
      checks: answer.meta.checks || [],
      libraryHits: (answer.meta.libraryHits || []).map((h) => ({
        id: h.id,
        title: h.title,
        kind: h.kind,
      })),
    };

    const { assistant } = await this.prisma.$transaction(async (tx) => {
      await tx.helperMessage.create({
        data: {
          userId: user.id,
          role: "user",
          content: message,
          replyMode,
        },
      });
      const assistantRow = await tx.helperMessage.create({
        data: {
          userId: user.id,
          role: "assistant",
          content: answer.content,
          replyMode,
          meta: persistedMeta,
        },
      });
      return { assistant: assistantRow };
    });

    return {
      reply: assistant,
      speak: replyMode === "voice",
      contacts: answer.meta.contacts || [],
      libraryHits: answer.meta.libraryHits || [],
      steps: answer.meta.steps || [],
      suggestions: answer.meta.suggestions || [],
      findings: answer.meta.findings || [],
      checks: answer.meta.checks || [],
      intent: answer.meta.intent,
    };
  }

  private async loadContacts(user?: User): Promise<ContactCard[]> {
    const settings = await this.prisma.orgSetting.findMany({
      where: {
        key: {
          in: [
            "support.super_admin_phone",
            "support.super_admin_name",
            "support.helpdesk_phone",
            "support.helpdesk_email",
          ],
        },
      },
    });
    const asText = (v: unknown): string => {
      if (typeof v === "string") return v;
      if (v && typeof v === "object" && "value" in (v as object)) {
        return String((v as { value: unknown }).value ?? "");
      }
      return v == null ? "" : String(v);
    };
    const map = Object.fromEntries(settings.map((s) => [s.key, asText(s.value)]));

    const admins = await this.prisma.user.findMany({
      where: {
        role: { in: [Role.SUPER_ADMIN, Role.ADMIN] },
        isActive: true,
        ...(user?.clinicId
          ? { OR: [{ role: Role.SUPER_ADMIN }, { clinicId: user.clinicId }, { clinicId: null }] }
          : {}),
      },
      select: {
        id: true,
        fullName: true,
        role: true,
        phone: true,
        email: true,
      },
      orderBy: [{ role: "asc" }, { fullName: "asc" }],
      take: 12,
    });

    const cards: ContactCard[] = admins.map((u) => ({
      id: u.id,
      fullName: u.fullName,
      role: u.role,
      phone: u.phone,
      email: u.email,
      label: u.role === Role.SUPER_ADMIN ? "Super Admin" : "Clinic Admin",
    }));

    if (map["support.super_admin_phone"]) {
      const existing = cards.find((c) => c.role === Role.SUPER_ADMIN);
      if (existing) {
        existing.phone = map["support.super_admin_phone"];
        if (map["support.super_admin_name"]) existing.fullName = map["support.super_admin_name"];
      } else {
        cards.unshift({
          id: "org-super-admin",
          fullName: map["support.super_admin_name"] || "Super Admin",
          role: Role.SUPER_ADMIN,
          phone: map["support.super_admin_phone"],
          email: map["support.helpdesk_email"] || null,
          label: "Super Admin",
        });
      }
    }

    if (map["support.helpdesk_phone"]) {
      cards.push({
        id: "org-helpdesk",
        fullName: "Clinic Helpdesk",
        role: "HELPDESK",
        phone: map["support.helpdesk_phone"],
        email: map["support.helpdesk_email"] || null,
        label: "Helpdesk",
      });
    }

    return cards;
  }

  private tokenize(message: string): string[] {
    return message
      .toLowerCase()
      .split(/[^a-z0-9+]+/i)
      .filter((t) => {
        if (!t) return false;
        if (t === "3d" || t === "rx" || t === "otp") return true;
        if (t.length <= 2) return false;
        return !STOP.has(t);
      })
      .slice(0, 10);
  }

  private async searchLibrary(message: string): Promise<LibraryHit[]> {
    const tokens = this.tokenize(message);
    if (!tokens.length) return [];

    const preferCase = /\bcase\b/.test(message.toLowerCase());
    const preferAnatomy = /(anatomy|3d|heart|lung|brain|coronary|abdomen)/.test(
      message.toLowerCase()
    );

    const items = await this.prisma.libraryItem.findMany({
      where: {
        published: true,
        OR: tokens.flatMap((t) => [
          { title: { contains: t, mode: "insensitive" as const } },
          { summary: { contains: t, mode: "insensitive" as const } },
          { tags: { has: t } },
          { body: { contains: t, mode: "insensitive" as const } },
        ]),
      },
      orderBy: [{ sortOrder: "asc" }, { updatedAt: "desc" }],
      take: 12,
      select: { id: true, title: true, kind: true, summary: true },
    });

    const score = (kind: string) => {
      if (preferCase && kind === "CASE_STUDY") return 0;
      if (preferAnatomy && kind === "ANATOMY") return 0;
      if (kind === "GUIDELINE") return 1;
      if (kind === "CASE_STUDY") return 2;
      if (kind === "ANATOMY") return 3;
      return 4;
    };

    return items
      .sort((a, b) => score(a.kind) - score(b.kind))
      .slice(0, 5);
  }

  private detectIntent(message: string): string {
    const m = message.toLowerCase();
    const broken = /(not work|broken|error|fail|stuck|issue|problem|bug|won't|cant|can't)/.test(
      m
    );

    if (
      /(diagnos(e|is|tic)|system check|check (my |the )?system|health check|why (is|did)|translate.*(error|message)|migration|get\/post|failed to fetch|should not exist)/.test(
        m
      )
    ) {
      return "diagnose";
    }

    if (
      /(who (do|should) i (call|contact)|phone number|super\s*admin|helpdesk|escalat)/.test(m) ||
      (/(contact|call|phone)/.test(m) && /(admin|support|helpdesk)/.test(m))
    ) {
      return "contacts";
    }

    if (/(sync|upload|download|offline|conflict|outbox)/.test(m))
      return broken ? "troubleshoot" : "sync";
    if (/(print|rx pad|prescription pad|\ba4\b|\ba5\b)/.test(m))
      return broken ? "troubleshoot" : "print";
    if (/(otp|login|sign\s*in|\bsms\b)/.test(m)) return broken ? "troubleshoot" : "otp";
    if (/(queue|waiting list|patient list)/.test(m)) return broken ? "troubleshoot" : "queue";
    if (
      (/\b(sign(ing)?|signature)\b/.test(m) || /\b(sign|finalize)\s+(the\s+)?(rx|prescription)\b/.test(m)) &&
      !/sign\s*in/.test(m)
    ) {
      return broken ? "troubleshoot" : "sign";
    }
    if (/(bmdc|registration number)/.test(m)) return "bmdc";
    if (/(update|installer|version)/.test(m)) return "update";

    if (/(case\s*stud|teaching case|m&m|differential)/.test(m)) return "case_study";
    if (/(3d|anatomy studio|explode|x-?ray model|interactive anatomy)/.test(m)) return "anatomy_3d";
    if (/(library|guideline|anatomy|journal|article|how\s*to)/.test(m)) return "library";

    if (broken) return "troubleshoot";
    if (/(contact|call|phone|admin|support)/.test(m)) return "contacts";
    return "general";
  }

  private contactLines(list: ContactCard[], limit = 3): string {
    if (!list.length) return "No admin contacts are configured yet — ask reception to set support phones.";
    return list
      .slice(0, limit)
      .map((c) => {
        const phone = c.phone ? ` · ${c.phone}` : "";
        return `• ${c.label}: ${c.fullName}${phone}`;
      })
      .join("\n");
  }

  private readingLines(hits: LibraryHit[]): string {
    if (!hits.length) return "";
    return (
      "\n\nWorth opening in Library:\n" +
      hits.map((h) => `• ${h.title}`).join("\n")
    );
  }

  private voiceTrim(text: string, voice: boolean): string {
    if (!voice) return text;
    return text
      .replace(/\n{2,}/g, ". ")
      .replace(/\n/g, " ")
      .replace(/[•\-]\s*/g, "")
      .replace(/\s{2,}/g, " ")
      .trim()
      .slice(0, 420);
  }

  private async buildAnswer(
    message: string,
    user: User,
    replyMode: "text" | "voice",
    extras?: { errorSnippet?: string; clientFindings?: string[] }
  ): Promise<{ content: string; meta: HelperMeta }> {
    const intent = this.detectIntent(message);
    const contacts = await this.loadContacts(user);
    const libraryHits = await this.searchLibrary(message);
    const doctorName = firstNameFrom(user.fullName);
    const voice = replyMode === "voice";

    const pack = (
      content: string,
      meta: Omit<HelperMeta, "intent"> & { intent?: string }
    ) => ({
      content: this.voiceTrim(content, voice),
      meta: { ...meta, intent: meta.intent || intent, contacts } as HelperMeta,
    });

    if (intent === "diagnose") {
      const result = await runSystemDiagnose(this.prisma, {
        doctorName,
        errorSnippet: extras?.errorSnippet || message,
        clientFindings: extras?.clientFindings,
        message,
      });
      return pack(`${result.content}\n\nPeople who can help:\n${this.contactLines(contacts, 2)}`, {
        intent: "diagnose",
        steps: result.steps,
        suggestions: result.suggestions,
        findings: result.findings,
        checks: result.checks,
        libraryHits,
      });
    }

    if (intent === "contacts") {
      return pack(
        `${doctorName}, here is who to call:\n\n${this.contactLines(contacts)}\n\nSay your clinic name and which screen you were on — that saves a round-trip.`,
        {
          steps: [
            "Prefer Clinic Admin for hours, queue, and chamber settings",
            "Call Super Admin for login, BMDC, OTP, or sync dead-letters",
            "Keep Helper → Contacts open while you dial",
          ],
          suggestions: ["Sync is stuck", "OTP never arrives", "Open a case study"],
          libraryHits,
        }
      );
    }

    if (intent === "sync") {
      return pack(
        `${doctorName}, sync is the bridge between this PC and the cloud.\n\n1. Glance at the header pill — Online / Offline / Syncing.\n2. When the network returns, tap Sync now.\n3. If Conflicts appear, open them and choose Keep local or Use cloud — do not ignore the warning.\n4. Signed prescriptions stay on this machine until upload succeeds.\n\nStill looping? Escalate:\n${this.contactLines(contacts, 2)}${this.readingLines(libraryHits)}`,
        {
          steps: [
            "Check header sync status",
            "Sync now while online",
            "Resolve Conflicts if warned",
            "Call Super Admin with the conflict id if it repeats",
          ],
          suggestions: ["Print is blank", "Who is Super Admin?", "How do I sign a prescription?"],
          libraryHits,
        }
      );
    }

    if (intent === "print") {
      return pack(
        `Printing a pad-ready Rx:\n\n1. Open a signed prescription from Queue or History.\n2. Choose Print / Rx pad.\n3. In the browser dialog set zoom to 100% and match chamber paper (usually A4).\n\nBlank pages are almost always zoom or paper size — not a missing signature.${this.readingLines(libraryHits)}`,
        {
          steps: [
            "Open a signed Rx",
            "Print / Rx pad",
            "Zoom 100% + correct paper",
          ],
          suggestions: ["How do I sync?", "Show print how-to", "Who do I call?"],
          libraryHits,
        }
      );
    }

    if (intent === "otp") {
      return pack(
        `Login uses a one-time code — there is no password to remember.\n\n1. Request a code with the phone or email on your doctor account.\n2. Enter the 6 digits before they expire (SMS and email both fire).\n3. If nothing arrives, Clinic Admin can open the OTP board and confirm the destination number.\n\n${this.contactLines(contacts, 2)}`,
        {
          steps: [
            "Request OTP on the login screen",
            "Check SMS, then email",
            "Ask Admin to verify the OTP log if empty",
          ],
          suggestions: ["Who is Super Admin?", "BMDC looks wrong", "App feels stuck"],
          libraryHits,
        }
      );
    }

    if (intent === "queue") {
      return pack(
        `Queue is today’s living waiting list.\n\n1. Open Queue in the left nav.\n2. Select a token to jump into the prescription workbench.\n3. After you Sign, that patient leaves waiting.\n\nEmpty list usually means reception has not enrolled anyone yet — ping Clinic Admin, not Super Admin.${this.readingLines(libraryHits)}`,
        {
          steps: ["Open Queue", "Pick a waiting token", "Sign to clear them from waiting"],
          suggestions: ["How do I sign?", "Print after sign", "Show diabetes guideline"],
          libraryHits,
        }
      );
    }

    if (intent === "sign") {
      return pack(
        `Signing locks the clinical decision — drafts do not.\n\n1. Capture complaint / diagnosis and at least one medicine line.\n2. Tap Sign (not only Save draft).\n3. Print anytime; sync uploads when you are online.\n\nIf Sign stays disabled, a required field is empty or your session expired — request a fresh OTP.${this.readingLines(libraryHits)}`,
        {
          steps: [
            "Fill complaint, diagnosis, medicines",
            "Click Sign",
            "Print offline if needed; sync later",
          ],
          suggestions: ["Print is blank", "Sync after signing", "Open coronary case"],
          libraryHits,
        }
      );
    }

    if (intent === "bmdc") {
      return pack(
        `BMDC is validated when your account is provisioned. If login rejects the number, only Super Admin can correct the profile — Clinic Admin cannot override registry fields.\n\n${this.contactLines(contacts, 2)}`,
        {
          steps: ["Note the exact BMDC error text", "Call Super Admin with your full name"],
          suggestions: ["Who is Super Admin?", "OTP never arrives"],
          libraryHits,
        }
      );
    }

    if (intent === "update") {
      return pack(
        `Packaged desktop builds check for updates while online. Accept the installer prompt, or ask Admin for the latest NSIS package.\n\nIf you only use the browser panel, you will not see the Electron updater — that is expected.`,
        {
          steps: ["Use the packaged desktop app", "Stay online for the check", "Ask Admin if the version never moves"],
          suggestions: ["Who do I call?", "Sync is stuck"],
          libraryHits,
        }
      );
    }

    if (intent === "case_study") {
      const cases = await this.prisma.libraryItem.findMany({
        where: { published: true, kind: "CASE_STUDY" },
        orderBy: { sortOrder: "asc" },
        take: 5,
        select: { id: true, title: true, kind: true, summary: true },
      });
      const hits = libraryHits.filter((h) => h.kind === "CASE_STUDY").length
        ? libraryHits.filter((h) => h.kind === "CASE_STUDY")
        : cases;
      return pack(
        `${doctorName}, case studies live under Library → Case studies — short OPD stories with discussion points (and often a pointer into the 3D studio).\n\nPick one, read the stem, then open any linked anatomy kit while you teach juniors.${this.readingLines(hits)}`,
        {
          intent: "case_study",
          steps: [
            "Open Library → Case studies",
            "Read stem + discussion",
            "Use Open 3D studio when the case suggests a kit",
          ],
          suggestions: ["Open 3D heart", "Show hypertension guideline", "Who do I call?"],
          libraryHits: hits,
        }
      );
    }

    if (intent === "anatomy_3d") {
      const kits = await this.prisma.libraryItem.findMany({
        where: { published: true, kind: "ANATOMY", tags: { has: "3d" } },
        orderBy: { sortOrder: "asc" },
        take: 6,
        select: { id: true, title: true, kind: true, summary: true },
      });
      const hits = libraryHits.filter((h) => h.kind === "ANATOMY").length
        ? libraryHits.filter((h) => h.kind === "ANATOMY")
        : kits;
      return pack(
        `The 3D Anatomy studio is first-party — not a Sketchfab iframe.\n\n1. Library → Anatomy → open a kit card.\n2. Tap Open 3D studio.\n3. Orbit with drag; try Explode, Isolate, X-ray, and Teach tour. Shortcuts: E explode, I isolate, X x-ray, F fullscreen.\n\nKits: heart, coronary territories, lungs, abdomen, brain.${this.readingLines(hits)}`,
        {
          intent: "anatomy_3d",
          steps: [
            "Library → Anatomy",
            "Open 3D studio on a kit",
            "Use Explode / Isolate / Teach tour",
          ],
          suggestions: ["Show coronary case", "Open lung anatomy", "Print how-to"],
          libraryHits: hits,
        }
      );
    }

    if (intent === "library") {
      const catalog = await this.prisma.libraryItem.groupBy({
        by: ["kind"],
        where: { published: true },
        _count: { _all: true },
      });
      const label: Record<string, string> = {
        GUIDELINE: "guidelines",
        ANATOMY: "anatomy kits",
        CASE_STUDY: "case studies",
        JOURNAL: "journals",
        HOWTO: "how-tos",
      };
      const counts =
        catalog.map((c) => `${label[c.kind] || c.kind}: ${c._count._all}`).join(" · ") ||
        "nothing published yet";
      return pack(
        `Library is your curated shelf — Super Admin publishes what you see.\n\nOn the shelf now: ${counts}.\n\nFilter by Guidelines, Anatomy (3D), Case studies, Journals, or How-to. Ask me a topic and I will point to the closest article.${this.readingLines(libraryHits)}`,
        {
          steps: [
            "Open Library from the left nav",
            "Filter by kind or search title / tags",
            "For anatomy, use Open 3D studio",
          ],
          suggestions: ["Show a case study", "Open 3D heart", "Hypertension guideline"],
          libraryHits,
        }
      );
    }

    if (intent === "troubleshoot") {
      const snippet = extras?.errorSnippet || message;
      const translated = translateTechnicalText(snippet);
      const looksTechnical =
        /migration|prisma|fetch|cors|eaddr|401|403|404|500|should not exist|postgres|jwt|timeout/i.test(
          snippet
        );
      if (looksTechnical || extras?.errorSnippet) {
        const report = findingsToPlainReport(doctorName, translated, extras?.clientFindings || []);
        return pack(
          `${report.content}\n\nPeople who can unblock you:\n${this.contactLines(contacts)}${this.readingLines(libraryHits)}`,
          {
            intent: "troubleshoot",
            steps: report.steps,
            suggestions: ["Diagnose my system", "Who is Super Admin?", "Sync is stuck"],
            findings: translated,
            libraryHits,
          }
        );
      }
      return pack(
        `Let’s pin it down, ${doctorName}.\n\n1. Which screen — Queue, Workbench, Sync, Print, or Login?\n2. Exact red text, if any (or tap Diagnose my system).\n3. Were you offline when it broke?\n\nFast checks: Sync pill not calm → Sync now / Conflicts. Cannot login → OTP board. Blank print → 100% zoom + A4.\n\nPeople who can unblock you:\n${this.contactLines(contacts)}${this.readingLines(libraryHits)}`,
        {
          steps: [
            "Capture screen name + error text",
            "Tap Diagnose my system for an automatic check",
            "Try Sync now if data looks stale",
            "Call Super Admin with those details",
          ],
          suggestions: ["Diagnose my system", "Who is Super Admin?", "Sync is stuck"],
          libraryHits,
        }
      );
    }

    const howto = await this.prisma.libraryItem.findMany({
      where: { published: true, kind: "HOWTO" },
      orderBy: { sortOrder: "asc" },
      take: 3,
      select: { id: true, title: true, kind: true, summary: true },
    });
    const hits = libraryHits.length ? libraryHits : howto;
    return pack(
      `${doctorName}, this is Clinical Support. Ask in plain language about operations, Library content, or escalation.\n\nExamples:\n• “Sync is stuck”\n• “Print came out blank”\n• “Show the chest pain case”\n• “Open 3D coronary”\n• “Who do I call?”\n\nReplies include next steps, Library links, and Admin contacts. Enable Voice reply to hear a spoken summary.${
        hits.length ? "\n\nSuggested reading:\n" + hits.map((h) => `• ${h.title}`).join("\n") : ""
      }`,
      {
        steps: [
          "Ask a concrete question",
          "Use suggestion chips under the reply",
          "Open Library hits with one tap",
        ],
        suggestions: [
          "Diagnose my system",
          "How do I sync?",
          "Show a case study",
          "Who is Super Admin?",
        ],
        libraryHits: hits,
      }
    );
  }
}

@Module({ controllers: [HelperController] })
export class HelperModule {}
