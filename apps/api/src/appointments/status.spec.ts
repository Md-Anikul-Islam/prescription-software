import { strict as assert } from "node:assert";
import { test } from "node:test";
import { payable, shownStatus } from "./status";

test("a confirmed visit reads as arrived with a serial, and as a no-show once its day has passed", () => {
  assert.equal(shownStatus("confirmed", "2026-12-23", "2026-12-23", false), "confirmed");
  assert.equal(shownStatus("confirmed", "2026-12-23", "2026-12-23", true), "arrived");
  assert.equal(shownStatus("confirmed", "2026-12-20", "2026-12-23", false), "no_show");
  assert.equal(shownStatus("confirmed", "2026-12-20", "2026-12-23", true), "arrived");
});

test("other statuses stay as set, and old rows read as the new names", () => {
  assert.equal(shownStatus("cancelled", "2026-12-20", "2026-12-23", false), "cancelled");
  assert.equal(shownStatus("followup", "2026-12-20", "2026-12-23", true), "followup");
  assert.equal(shownStatus("done", "2026-12-20", "2026-12-23", true), "completed");
  assert.equal(shownStatus("booked", "2026-12-25", "2026-12-23", false), "confirmed");
});

test("payable is the fee less the discount, never below 0", () => {
  assert.equal(payable(800, 150), 650);
  assert.equal(payable(800, null), 800);
  assert.equal(payable(300, 500), 0);
  assert.equal(payable(null, 100), undefined);
});
