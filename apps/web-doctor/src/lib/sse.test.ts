import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { grouped, retryDelay, sseReader } from "./sse.ts";

describe("sseReader", () => {
  it("joins messages split anywhere", () => {
    const text = "event: ready\ndata: {}\n\nevent: queue\ndata: {}\n\n";
    for (let cut = 0; cut <= text.length; cut++) {
      const heard: string[] = [];
      const read = sseReader((n) => heard.push(n));
      read(text.slice(0, cut));
      read(text.slice(cut));
      assert.deepEqual(heard, ["ready", "queue"]);
    }
  });
  it("waits for the end of a message", () => {
    const heard: string[] = [];
    sseReader((n) => heard.push(n))("event: queue\ndata: {}\n");
    assert.deepEqual(heard, []);
  });
});

describe("grouped", () => {
  it("runs once for signals that come together", async () => {
    const runs: string[][] = [];
    const add = grouped((n) => runs.push([...n].sort()), 10);
    add(["queue"]);
    add(["queue", "appointments"]);
    await new Promise((r) => setTimeout(r, 40));
    add(["org"]);
    await new Promise((r) => setTimeout(r, 40));
    assert.deepEqual(runs, [["appointments", "queue"], ["org"]]);
  });
});

describe("retryDelay", () => {
  it("grows to 30 seconds", () => {
    assert.equal(retryDelay(0, 1), 1000);
    assert.equal(retryDelay(2, 1), 4000);
    assert.equal(retryDelay(50, 1), 30_000);
    assert.equal(retryDelay(50, 0), 15_000);
  });
});
