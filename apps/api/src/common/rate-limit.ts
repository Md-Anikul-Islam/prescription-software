/** Tiny in-memory sliding window (per-process). Enough for single-node Phase 1. */

import { HttpException, HttpStatus } from "@nestjs/common";

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

export function takeToken(
  key: string,
  limit: number,
  windowMs: number
): { ok: true } | { ok: false; retryAfterSec: number } {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || now >= b.resetAt) {
    b = { count: 0, resetAt: now + windowMs };
    buckets.set(key, b);
  }
  b.count += 1;
  if (b.count > limit) {
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((b.resetAt - now) / 1000)) };
  }
  return { ok: true };
}

/** Counts one attempt; past the limit, answers 429. */
export function enforceLimit(key: string, limit: number, windowMs: number, message: string) {
  pruneRateLimitBuckets();
  const gate = takeToken(key, limit, windowMs);
  if (gate.ok) return;
  throw new HttpException(
    {
      statusCode: HttpStatus.TOO_MANY_REQUESTS,
      message: `${message} — try again in ${Math.ceil(gate.retryAfterSec / 60)} min`,
      retryAfterSec: gate.retryAfterSec,
    },
    HttpStatus.TOO_MANY_REQUESTS
  );
}

export function clearTokens(key: string) {
  buckets.delete(key);
}

/** Opportunistic prune to keep the map small under abuse. */
export function pruneRateLimitBuckets() {
  const now = Date.now();
  for (const [k, b] of buckets) {
    if (now >= b.resetAt) buckets.delete(k);
  }
}
