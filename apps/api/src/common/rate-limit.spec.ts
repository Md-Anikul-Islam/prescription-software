import { strict as assert } from "node:assert";
import { test } from "node:test";
import { HttpException } from "@nestjs/common";
import { RateLimiter } from "./rate-limit";

const is429 = (e: unknown) => e instanceof HttpException && e.getStatus() === 429;

test("answers 429 past the limit, per key", async () => {
  const limits = new RateLimiter();
  await limits.enforce("a", 2, 60_000, "Too many");
  await limits.enforce("a", 2, 60_000, "Too many");
  await assert.rejects(limits.enforce("a", 2, 60_000, "Too many"), is429);
  await limits.enforce("b", 2, 60_000, "Too many");
});

test("clear starts the count again", async () => {
  const limits = new RateLimiter();
  await limits.enforce("a", 1, 60_000, "Too many");
  await limits.clear("a");
  await limits.enforce("a", 1, 60_000, "Too many");
});

test("a new window starts the count again", async () => {
  const limits = new RateLimiter();
  await limits.enforce("a", 1, 5, "Too many");
  await new Promise((r) => setTimeout(r, 15));
  await limits.enforce("a", 1, 5, "Too many");
});
