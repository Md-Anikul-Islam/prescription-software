import { strict as assert } from "node:assert";
import { test } from "node:test";
import { UnauthorizedException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import { RateLimiter } from "../common/rate-limit";
import type { MessageRetryService } from "../notify/message-retry.service";
import type { NotifyService } from "../notify/notify.service";
import type { PrismaService } from "../prisma/prisma.service";
import type { RedisService } from "../redis/redis.service";
import { AuthService } from "./auth.service";
import type { BmdcService } from "./bmdc.service";
import { MemoryOtpStore } from "./otp-store";
import { OtpService } from "./otp.service";
import type { SessionsService } from "./sessions.service";

const limits = { ttlMs: 60_000, maxAttempts: 3, maxSends: 2, windowMs: 60_000 };

test("a code works once", async () => {
  const s = new MemoryOtpStore(limits);
  await s.put("p", "right", "log");
  assert.equal(await s.take("p", "wrong", false), null);
  assert.equal(await s.take("p", "right", false), "log");
  assert.equal(await s.take("p", "right", false), null);
});

test("too many wrong tries end the code, and a new code starts again", async () => {
  const s = new MemoryOtpStore(limits);
  await s.put("p", "right", "log");
  for (let i = 0; i < 3; i++) await s.take("p", "wrong", false);
  assert.equal(await s.take("p", "right", false), null);
  await s.put("p", "right", "log2");
  assert.equal(await s.take("p", "right", false), "log2");
});

test("an expired code fails, and codes cannot be asked for again at once", async () => {
  const s = new MemoryOtpStore({ ...limits, ttlMs: -1 });
  await s.put("p", "right", "log");
  assert.equal(await s.take("p", "right", false), null);
  assert.equal(await s.begin("p"), "ok");
  assert.equal(await s.begin("p"), "wait");
});

// verify() is async: without `await`, every code would log in.
test("login refuses a wrong code and accepts the right one", async () => {
  const user = { id: "u", phone: "+8801711000099", role: "SUPER_ADMIN", isActive: true };
  let sent = "";
  const prisma = {
    user: { findFirst: async () => user },
    otpDeliveryLog: { create: async ({ data }: { data: { code: string } }) => ((sent = data.code), { id: "log" }), update: async () => ({}) },
  } as unknown as PrismaService;
  const config = { get: (k: string) => (k === "AUTH_OTP_MODE" ? "live" : undefined) } as unknown as ConfigService;
  const notify = { send: async () => ({ ok: true, dryRun: true, provider: "test" }) } as unknown as NotifyService;
  const otp = new OtpService(config, notify, prisma, { client: null } as unknown as RedisService, { otp: () => undefined } as unknown as MessageRetryService);
  const auth = new AuthService(prisma, { open: async () => ({ accessToken: "token", expiresInSec: 900 }) } as unknown as SessionsService, otp, { status: () => ({}) } as unknown as BmdcService, new RateLimiter());

  await otp.requestOtp(user.phone);
  const wrong = sent === "111111" ? "222222" : "111111";
  await assert.rejects(auth.login({ phone: user.phone, otp: wrong }), UnauthorizedException);
  assert.equal((await auth.login({ phone: user.phone, otp: sent })).accessToken, "token");
  await assert.rejects(auth.login({ phone: user.phone, otp: sent }), UnauthorizedException);
});
