import { strict as assert } from "node:assert";
import { test } from "node:test";
import { resolveJwtSecret } from "./jwt-secret";

test("production rejects missing, published and short secrets", () => {
  for (const bad of [undefined, "", "   ", "dev-secret", "change-me-in-production-use-long-random-string", "a".repeat(31)]) {
    assert.throws(() => resolveJwtSecret(bad, "production"), /JWT_SECRET/);
  }
});

test("production accepts a long private secret", () => {
  assert.equal(resolveJwtSecret("k".repeat(32), "production"), "k".repeat(32));
});

test("development falls back when no secret is set", () => {
  assert.equal(resolveJwtSecret("", "development"), "dev-secret");
  assert.equal(resolveJwtSecret("mine", undefined), "mine");
});
