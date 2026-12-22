import assert from "node:assert/strict";
import { test } from "node:test";
import { newOfflineCodes } from "./offlineCodes.ts";

test("offline Rx ids match the live sign format", () => {
  const codes = newOfflineCodes();
  assert.match(codes.id, /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.match(codes.shareToken, /^[0-9a-f]{32}$/);
  assert.match(codes.verifyCode, /^[0-9A-F]{16}$/);
  assert.notEqual(newOfflineCodes().id, codes.id);
});
