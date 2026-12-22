import { strict as assert } from "node:assert";
import { test } from "node:test";
import { announcement, isFreshCall, movedOrder, neighbours, publicName, waitedText } from "./rules.ts";

test("only recent calls are read aloud, on the server's clock", () => {
  const server = "2026-12-22T10:00:30.000Z";
  assert.equal(isFreshCall("2026-12-22T10:00:10.000Z", server), true);
  assert.equal(isFreshCall("2026-12-22T09:50:00.000Z", server), false);
  assert.equal(isFreshCall(null, server), false);
  assert.equal(isFreshCall("2026-12-22T10:00:10.000Z", undefined), true);
});

const EN = "Serial number {serial}, {name}, please come to the doctor's room.";
const BN = "সিরিয়াল নম্বর {serial}, {name}, অনুগ্রহ করে ডাক্তারের রুমে আসুন।";

test("announcement names the patient in each language", () => {
  const p = { serial: 12, name: "Rahima Begum", nameBn: "রহিমা বেগম" };
  assert.equal(announcement(EN, p, "en"), "Serial number 12, Rahima Begum, please come to the doctor's room.");
  assert.equal(announcement(BN, p, "bn"), "সিরিয়াল নম্বর ১২, রহিমা বেগম, অনুগ্রহ করে ডাক্তারের রুমে আসুন।");
});

test("announcement stays a clean sentence without a name", () => {
  const p = { serial: 7, name: "", nameBn: "" };
  assert.equal(announcement(EN, p, "en"), "Serial number 7, please come to the doctor's room.");
  assert.equal(announcement("Please come, {name}.", p, "en"), "Please come.");
  assert.equal(announcement("{name}, serial {serial}", p, "en"), "serial 7");
});

test("a drop is described by its neighbour, and gives the same order back", () => {
  assert.deepEqual(neighbours(["a", "x", "b"], "x"), { beforeId: "b" });
  assert.deepEqual(neighbours(["a", "b", "x"], "x"), { afterId: "b" });
  assert.deepEqual(neighbours(["x"], "x"), {});
  assert.deepEqual(movedOrder(["x", "a", "b"], "x", { afterId: "b" }), ["a", "b", "x"]);
  assert.deepEqual(movedOrder(["a", "b", "x"], "x", { beforeId: "a" }), ["x", "a", "b"]);
});

test("publicName and waitedText", () => {
  assert.equal(publicName("Md. Karim Uddin", "short"), "Md. Karim U.");
  assert.equal(publicName("Karim", "none"), "");
  const now = Date.parse("2026-12-20T10:00:00Z");
  assert.equal(waitedText("2026-12-20T09:48:30Z", now), "11 min");
  assert.equal(waitedText("2026-12-20T07:55:00Z", now), "2 h 5 min");
  assert.equal(waitedText(undefined, now), "");
});
