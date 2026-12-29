import assert from "node:assert/strict";
import { test } from "node:test";
import { paint, segsOf, withMark } from "./highlight.ts";

test("name and note are marked and cleared apart", () => {
  const both = withMark(withMark(undefined, "name", "#fff176"), "note", "#bbdefb");
  assert.deepEqual(both, { name: "#fff176", note: "#bbdefb" });
  assert.deepEqual(withMark(both, "name", undefined), { note: "#bbdefb" });
  assert.equal(withMark({ note: "#bbdefb" }, "note", undefined), undefined);
});

test("a printed line is coloured where the name and the note are", () => {
  const line = "Family: Asthma (mother; mild)";
  const segs = segsOf(line, { name: "#fff176", note: "#bbdefb" }, "Asthma", "mother; mild");
  assert.deepEqual(paint(line, segs), [{ text: "Family: " }, { text: "Asthma", color: "#fff176" }, { text: " (" }, { text: "mother; mild", color: "#bbdefb" }, { text: ")" }]);
  // The renderer prints the line in two pieces: each keeps its own colours.
  assert.deepEqual(paint("Asthma (mother; mild)", segs, 8)[0], { text: "Asthma", color: "#fff176" });
});

test("a note that repeats the name is not mistaken for it", () => {
  assert.deepEqual(segsOf("Pain (Pain)", { note: "#bbdefb" }, "Pain", "Pain"), [{ from: 6, to: 10, color: "#bbdefb" }]);
  assert.deepEqual(segsOf("Pain", { note: "#bbdefb" }, "Pain", ""), []);
  assert.deepEqual(paint("Pain", undefined), [{ text: "Pain" }]);
});
