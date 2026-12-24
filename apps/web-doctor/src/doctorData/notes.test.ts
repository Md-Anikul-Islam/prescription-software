import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hasNote, namesPatient, noteKey, noteOptions, noteParts, toggleNote } from "./notes.ts";

describe("notes", () => {
  it("adds and removes a note that has commas itself", () => {
    const one = "Central, on exertion";
    const both = toggleNote(one, "Worse at night");
    assert.equal(both, "Central, on exertion, Worse at night");
    assert.equal(toggleNote(both, one), "Worse at night");
    assert.equal(hasNote("Worse at night", "Worse"), false);
  });

  it("learns picked notes apart and typed text whole", () => {
    assert.deepEqual(noteParts("At night, Tepid sponging, if above 102", ["At night"]), ["At night", "Tepid sponging, if above 102"]);
    assert.deepEqual(noteParts("", ["At night"]), []);
  });

  it("offers this item's notes, then the section's others, once each", () => {
    assert.deepEqual(noteOptions(["At night", "With chills"], ["with  chills", "Dry"], ""), [
      { note: "At night", mine: true },
      { note: "With chills", mine: true },
      { note: "Dry", mine: false },
    ]);
    assert.deepEqual(noteOptions(["At night"], ["Dry"], "dr").map((o) => o.note), ["Dry"]);
  });

  it("keys the same note once per item", () => {
    assert.equal(noteKey("cc", "Fever", "At night"), noteKey("cc", " fever", "at  NIGHT"));
    assert.notEqual(noteKey("cc", "Fever", "At night"), noteKey("cc", "Cough", "At night"));
  });

  it("never remembers a patient's name or a phone number", () => {
    const p = { name: "Abdur Rahim", nameBn: "আব্দুর রহিম" };
    assert.equal(namesPatient("Call Rahim's son", p), true);
    assert.equal(namesPatient("রহিমের ছেলে আসবে", p), true);
    assert.equal(namesPatient("Call 01711-234567", null), true);
    assert.equal(namesPatient("ফোন ০১৭১১২৩৪৫৬৭", null), true);
    assert.equal(namesPatient("Tepid sponging if above 102, BP 120/80", p), false);
  });
});
