import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RxContentV2 } from "../editor/content";
import { noteKey } from "./notes.ts";
import { pastNotes } from "./pastNotes.ts";

const pain = (note: string) => ({ cc: [{ label: "Pain", note }] });
const day = (n: number) => `2026-10-${String(n).padStart(2, "0")}T10:00:00.000Z`;

describe("pastNotes", () => {
  it("counts each prescription once, with its own date", () => {
    const out = pastNotes([{ content: pain("severe"), at: day(20) }, { content: pain("Severe"), at: day(1) }]);
    assert.equal(out.length, 1);
    assert.equal(out[0].key, noteKey("cc", "Pain", "severe"));
    assert.equal(out[0].useCount, 2);
    assert.equal(out[0].lastUsedAt, day(20));
    assert.ok(out[0].score! > 1.7 && out[0].score! < 2);
  });

  it("tells notes picked together apart", () => {
    const out = pastNotes([{ content: pain("severe"), at: day(1) }, { content: pain("severe, at night"), at: day(2) }]);
    assert.deepEqual(out.map((i) => [i.data.label, i.useCount]), [["severe", 2], ["at night", 1]]);
  });

  it("takes remarks, but not medicines, terms or When options", () => {
    const rx = [{ brand: "Napa", generic: "", form: "tab", strength: "", note: "খাবার পরে, ভরা পেটে নয়" }] as RxContentV2["rx"];
    const out = pastNotes([{ content: { rx, cc: [{ label: "Fever" }] }, at: day(1) }]);
    assert.deepEqual(out.map((i) => [i.kind, i.data.label]), [["term", "ভরা পেটে নয়"]]);
  });

  it("skips the patient's name and phone numbers, and copes with missing sections", () => {
    const patient = { name: "Karim Uddin" };
    assert.deepEqual(pastNotes([
      { content: pain("Karim called"), at: day(1), patient },
      { content: pain("call 01712345678"), at: day(2), patient },
      { content: {}, at: day(3) },
    ]), []);
  });
});
