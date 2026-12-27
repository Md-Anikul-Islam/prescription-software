import { strict as assert } from "node:assert";
import { test } from "node:test";
import { HttpException } from "@nestjs/common";
import { clearTokens, enforceLimit } from "./rate-limit";

test("enforceLimit answers 429 past the limit, per key", () => {
  enforceLimit("t:a", 2, 60_000, "Too many");
  enforceLimit("t:a", 2, 60_000, "Too many");
  assert.throws(
    () => enforceLimit("t:a", 2, 60_000, "Too many"),
    (e: unknown) => e instanceof HttpException && e.getStatus() === 429
  );
  enforceLimit("t:b", 2, 60_000, "Too many");
});

test("clearTokens resets the count after a successful login", () => {
  enforceLimit("t:c", 1, 60_000, "Too many");
  clearTokens("t:c");
  enforceLimit("t:c", 1, 60_000, "Too many");
});
