import { strict as assert } from "node:assert";
import { beforeEach, test } from "node:test";
import { createSession } from "../../../shared/session.mjs";

const box = new Map<string, string>();
const g = globalThis as unknown as Record<string, unknown>;
g.localStorage = { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, String(v)), removeItem: (k: string) => void box.delete(k) };

let calls: string[] = [];
let server: (path: string, bearer: string, body: string) => Response;
let out = 0;
g.fetch = async (url: string, init: RequestInit) => {
  const bearer = ((init.headers as Record<string, string>)?.Authorization || "").replace("Bearer ", "");
  calls.push(`${url} ${bearer}`.trim());
  return server(url, bearer, String(init.body ?? ""));
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const make = () => createSession({ app: "doctor", tokenKey: "t", apiBase: () => "", onSignedOut: () => out++ });
const good = (path: string, bearer: string) =>
  path === "/auth/refresh" ? json({ accessToken: "new", expiresInSec: 900 }) : json({}, bearer === "new" ? 200 : 401);

beforeEach(() => {
  box.clear();
  calls = [];
  out = 0;
  delete g.window;
  server = good;
});

test("an old token is renewed once for many requests, and they are repeated", async () => {
  const s = make();
  await s.save({ accessToken: "old", expiresInSec: 900 });
  const all = await Promise.all([1, 2, 3].map(() => s.fetch("/x")));
  assert.deepEqual(all.map((r) => r.status), [200, 200, 200]);
  assert.equal(calls.filter((c) => c === "/auth/refresh").length, 1);
  assert.equal(out, 0);
});

test("it is renewed before it runs out, without a failed request", async () => {
  const s = make();
  await s.save({ accessToken: "old", expiresInSec: 900 });
  box.set("t.until", String(Date.now() - 1));
  await s.fetch("/x");
  assert.deepEqual(calls, ["/auth/refresh", "/x new"]);
});

test("no answer never signs out, a refusal does", async () => {
  const s = make();
  await s.save({ accessToken: "old", expiresInSec: 900 });
  server = (path) => (path === "/auth/refresh" ? json({}, 503) : json({}, 401));
  await assert.rejects(s.fetch("/x"), /Failed to fetch/);
  assert.equal(s.token(), "old");
  assert.equal(out, 0);
  server = () => json({}, 401);
  assert.equal((await s.fetch("/x")).status, 401);
  assert.equal(s.token(), "");
  assert.equal(out, 1);
});

test("a login from before sessions is used as it is", async () => {
  box.set("t", "new");
  assert.equal((await make().fetch("/x")).status, 200);
  assert.deepEqual(calls, ["/x new"]);
});

test("signing out while a renewal is on its way stays signed out", async () => {
  const s = make();
  await s.save({ accessToken: "old", expiresInSec: 900 });
  server = (path, bearer) => {
    if (path === "/auth/refresh") s.logout();
    return good(path, bearer);
  };
  await s.fetch("/x");
  assert.equal(s.token(), "");
});

test("a sign-out without a connection reaches the server later", async () => {
  const s = make();
  await s.save({ accessToken: "old", expiresInSec: 900 });
  server = () => { throw new TypeError("offline"); };
  s.logout();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(s.token(), "");
  assert.equal(box.get("t.ended"), "old");
});

test("the desktop app keeps the refresh token in its own store", async () => {
  let kept: string | null = null;
  g.window = { clinicalOSDesktop: { sessionTokenGet: async () => kept, sessionTokenSet: async (_: string, t: string | null) => void (kept = t) } };
  const s = make();
  assert.deepEqual(s.loginFields(), { app: "doctor", keep: "token" });
  await s.save({ accessToken: "old", expiresInSec: 900, refreshToken: "r1" });
  server = (path, bearer, body) => {
    if (path !== "/auth/refresh") return good(path, bearer);
    assert.deepEqual(JSON.parse(body), { app: "doctor", refreshToken: "r1" });
    return json({ accessToken: "new", expiresInSec: 900, refreshToken: "r2" });
  };
  assert.equal((await s.fetch("/x")).status, 200);
  assert.equal(kept, "r2");
  assert.ok(![...box.values()].includes("r2"));
  g.window = { clinicalOSDesktop: {} }; // an older desktop app
  assert.deepEqual(make().loginFields(), {});
});
