import { strict as assert } from "node:assert";
import { test } from "node:test";
import { deviceName, hashToken, judge, newRefreshToken, nextToken, readCookie, sessionIdOf } from "./session-token";

const id = "3f0c8a52-7f0e-4a7e-9a0e-0d5a8b0f1c22";
const min = 60_000;

test("the next token is repeatable, but not guessable without the server's secret", () => {
  const t = newRefreshToken(id);
  assert.equal(sessionIdOf(t), id);
  assert.equal(nextToken(t, "s"), nextToken(t, "s"));
  assert.notEqual(nextToken(t, "s"), nextToken(t, "other"));
  assert.equal(sessionIdOf(nextToken(t, "s")), id);
  for (const bad of [undefined, 5, "", id, `${id}.short`]) assert.equal(sessionIdOf(bad), null);
});

test("a lost answer can be asked for again, however late", () => {
  const old = hashToken("old");
  const s = { tokenHash: hashToken("new"), previousHash: old, confirmed: false, rotatedAt: new Date(Date.now() - 600 * min) };
  assert.equal(judge(s, hashToken("new")), "rotate");
  assert.equal(judge(s, old), "repeat");
});

test("an old token is stolen once the new one is in use", () => {
  const old = hashToken("old");
  const s = { tokenHash: hashToken("new"), previousHash: old, confirmed: true, rotatedAt: new Date(Date.now() - min) };
  assert.equal(judge(s, old), "stolen");
  assert.equal(judge({ ...s, rotatedAt: new Date() }, old), "repeat"); // two tabs at once
  assert.equal(judge(s, hashToken("older")), "stolen");
});

test("cookies and device names", () => {
  assert.equal(readCookie("a=1; cos_rt_doctor=x.y; b=2", "cos_rt_doctor"), "x.y");
  assert.equal(readCookie("xcos_rt_doctor=1", "cos_rt_doctor"), undefined);
  assert.equal(deviceName("Mozilla/5.0 (Windows NT 10.0) Chrome/126 Safari/537"), "Chrome on Windows");
  assert.equal(deviceName("Mozilla/5.0 (Windows NT 10.0) Chrome/126 Electron/33 Safari/537"), "Desktop app on Windows");
  assert.equal(deviceName(undefined), "Browser");
});
