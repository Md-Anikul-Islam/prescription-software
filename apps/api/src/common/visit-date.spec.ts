import { strict as assert } from "node:assert";
import { test } from "node:test";
import { todayVisitDate, todayVisitDateCandidates, visitDateFromClient } from "./visit-date";

test("todayVisitDate uses the Bangladesh clinic day", () => {
  assert.equal(todayVisitDate(new Date("2026-12-16T17:59:00Z")).toISOString(), "2026-12-16T12:00:00.000Z");
  assert.equal(todayVisitDate(new Date("2026-12-16T18:00:00Z")).toISOString(), "2026-12-17T12:00:00.000Z");
});

test("todayVisitDateCandidates include UTC midnight of the clinic day", () => {
  const days = todayVisitDateCandidates(new Date("2026-12-16T18:00:00Z")).map((d) => d.toISOString());
  assert.deepEqual(days, ["2026-12-17T12:00:00.000Z", "2026-12-17T00:00:00.000Z"]);
});

test("visitDateFromClient keeps a YYYY-MM-DD clinic day", () => {
  assert.equal(visitDateFromClient("2026-12-21").toISOString(), "2026-12-21T12:00:00.000Z");
});

test("visitDateFromClient uses the clinic day of an ISO timestamp", () => {
  assert.equal(visitDateFromClient("2026-12-20T19:30:00.000Z").toISOString(), "2026-12-21T12:00:00.000Z");
});
