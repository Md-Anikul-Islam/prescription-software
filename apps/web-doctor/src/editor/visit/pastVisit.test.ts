import assert from "node:assert/strict";
import { test } from "node:test";
import { followUpFromPast } from "./pastFollowUp.ts";

const rx = (followUpDate: string, authoredOn = "2026-12-03T10:00:00.000Z") => ({ followUpDate, authoredOn });

test("repeat keeps a follow-up that was only written as words", () => {
  const out = followUpFromPast(rx("Follow-up in 7 days"), null, "2026-12-20");
  assert.equal(out?.days, 7);
  assert.equal(out?.date, "2026-12-27");
});

test("repeat keeps a v2 follow-up that has texts and no day count", () => {
  const out = followUpFromPast(rx(""), { texts: ["report সহ আসবেন"] }, "2026-12-20");
  assert.deepEqual(out?.texts, ["report সহ আসবেন"]);
});

test("repeat keeps a same-day follow-up (days = 0)", () => {
  const out = followUpFromPast(rx(""), { days: 0, date: "2026-12-03", texts: [] }, "2026-12-20");
  assert.equal(out?.days, 0);
  assert.equal(out?.date, "2026-12-20");
});

test("repeat shifts a date-only follow-up by the original interval", () => {
  const out = followUpFromPast(rx(""), { date: "2026-12-10", texts: [] }, "2026-12-20");
  assert.equal(out?.days, 7);
  assert.equal(out?.date, "2026-12-27");
});

test("repeat of a past ISO follow-up with a 0-day interval lands on today", () => {
  const out = followUpFromPast(rx("2026-12-03", "2026-12-03T10:00:00.000Z"), null, "2026-12-20");
  assert.equal(out?.days, 0);
  assert.equal(out?.date, "2026-12-20");
});
