import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Queue, UnrecoverableError, Worker, type Job } from "bullmq";
import { PrismaService } from "../prisma/prisma.service";
import { PREFIX, RedisService } from "../redis/redis.service";
import { NotifyService, SMS_LIMIT_ERROR } from "./notify.service";
import type { NotifyChannel, NotifyResult } from "./notify.types";

/** Only IDs: the phone number, code and text are read from PostgreSQL when it is sent. */
type Task = { kind: "otp" | "share"; id: string; channel: NotifyChannel };

export const otpText = (purpose: string, code: string, seconds: number) =>
  `Clinical OS ${purpose} code: ${code}. Valid for ${seconds} seconds. Do not share.`;

/**
 * Sends again, in the background, messages whose first try failed. The first
 * try stays in the request, so people see at once what happened. Without
 * Redis a failed message is not sent again.
 */
@Injectable()
export class MessageRetryService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(MessageRetryService.name);
  private queue?: Queue<Task>;
  private worker?: Worker<Task>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notify: NotifyService,
    private readonly redis: RedisService,
  ) {}

  onModuleInit() {
    const url = process.env.REDIS_URL?.trim();
    if (!url) return;
    const options = { connection: { url, maxRetriesPerRequest: null }, prefix: `${PREFIX}jobs` };
    this.queue = new Queue<Task>("messages", options);
    this.worker = new Worker<Task>("messages", (job) => this.run(job), { ...options, concurrency: 5 });
    // Needed: an unhandled "error" would stop the API. RedisService already logs outages.
    this.queue.on("error", () => undefined);
    this.worker.on("error", () => undefined);
    this.worker.on("failed", (job, err) => {
      if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) this.log.error(`Message not sent (${job.data.kind}, ${job.data.channel}): ${err.message}`);
    });
  }

  async onModuleDestroy() {
    await Promise.allSettled([this.worker?.close(true), this.queue?.close()]);
  }

  /** Two quick tries: a login code is soon useless. */
  otp(logId: string, result: NotifyResult) {
    this.add({ kind: "otp", id: logId, channel: result.channel }, result, { delay: 5000, attempts: 2, backoff: { type: "fixed", delay: 15_000 }, removeOnFail: true });
  }

  /** `auditId` is the log entry of the share, which holds the number it goes to. */
  share(auditId: string, result: NotifyResult) {
    this.add({ kind: "share", id: auditId, channel: result.channel }, result, { delay: 30_000, attempts: 4, backoff: { type: "exponential", delay: 60_000 }, removeOnFail: { count: 200 } });
  }

  private add(task: Task, first: NotifyResult, opts: object) {
    if (first.ok || first.error === SMS_LIMIT_ERROR || !this.queue || this.redis.state() !== "up") return;
    void this.queue
      .add(task.kind, task, { jobId: `${task.kind}-${task.id}-${task.channel}`, removeOnComplete: true, ...opts })
      .catch((err: Error) => this.log.warn(`Message not queued again: ${err.message}`));
  }

  /** Shared prescriptions that could not be sent, newest first. */
  async failed(): Promise<{ count: number; latest: { prescriptionId: string | null; channel: string; reason: string; at: string }[] }> {
    if (!this.queue || this.redis.state() !== "up") return { count: 0, latest: [] };
    try {
      const [count, jobs] = await Promise.all([this.queue.getFailedCount(), this.queue.getFailed(0, 9)]);
      const audits = await this.prisma.auditLog.findMany({ where: { id: { in: jobs.map((j) => j.data.id) } }, select: { id: true, entityId: true } });
      const rx = new Map(audits.map((a) => [a.id, a.entityId]));
      return {
        count,
        latest: jobs.map((j) => ({ prescriptionId: rx.get(j.data.id) ?? null, channel: j.data.channel, reason: j.failedReason, at: new Date(j.finishedOn ?? j.timestamp).toISOString() })),
      };
    } catch {
      return { count: 0, latest: [] };
    }
  }

  private async run(job: Job<Task>) {
    const result = job.data.kind === "otp" ? await this.sendOtp(job.data) : await this.sendShare(job.data);
    if (!result || result.ok) return;
    if (result.error === SMS_LIMIT_ERROR) throw new UnrecoverableError(result.error);
    throw new Error(result.error || "Not sent");
  }

  private async sendOtp({ id, channel }: Task): Promise<NotifyResult | null> {
    const log = await this.prisma.otpDeliveryLog.findUnique({ where: { id } });
    const to = channel === "email" ? log?.email : log?.phone;
    if (!log || !to || log.consumedAt) return null;
    const left = Math.floor((log.expiresAt.getTime() - Date.now()) / 1000);
    // A newer code has replaced this one.
    const newer = await this.prisma.otpDeliveryLog.count({ where: { phone: log.phone, createdAt: { gt: log.createdAt } } });
    if (left < 20 || newer) return null;
    const result = await this.notify.send({ to, channel, body: otpText(log.purpose, log.code, left), meta: channel === "email" ? { subject: `Clinical OS verification code: ${log.code}` } : undefined });
    const { ok, dryRun, provider, error = null } = result;
    await this.prisma.otpDeliveryLog.update({
      where: { id },
      data: channel === "email" ? { emailOk: ok, emailDryRun: dryRun, emailProvider: provider, emailError: error } : { smsOk: ok, smsDryRun: dryRun, smsProvider: provider, smsError: error },
    });
    return result;
  }

  private async sendShare({ id, channel }: Task): Promise<NotifyResult | null> {
    const audit = await this.prisma.auditLog.findUnique({ where: { id } });
    const to = (audit?.meta as { to?: string } | null)?.to;
    if (!audit?.entityId || !to) return null;
    const rx = await this.prisma.prescription.findUnique({
      where: { id: audit.entityId },
      select: { id: true, status: true, shareToken: true, verifyCode: true, patient: { select: { name: true, deletedAt: true } }, doctor: { select: { fullName: true } } },
    });
    if (!rx?.shareToken || rx.status !== "SIGNED" || rx.patient.deletedAt) return null;
    const body = this.notify.buildShareBody({ patientName: rx.patient.name, doctorName: rx.doctor.fullName, verifyCode: rx.verifyCode, shareToken: rx.shareToken });
    const result = await this.notify.send({ to, channel, body });
    if (result.ok) {
      await this.prisma.auditLog.create({ data: { actorId: audit.actorId, action: "prescription.share.retry", entityType: "Prescription", entityId: rx.id, meta: { to, channel, first: id } } });
    }
    return result;
  }
}
