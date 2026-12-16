import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyTermsDelta, revOf, type TermsPackBody } from "./delta.ts";

const columns = ["id", "section", "specialty", "label", "labelBn", "code", "subType", "score", "meta"];
const pack = (): TermsPackBody => ({
  version: "r10",
  rev: 10,
  columns,
  terms: [
    ["t1", "cc", "", "Fever", null, null, null, 5, null],
    ["t2", "cc", "", "Cough", null, null, null, 3, null],
  ],
  groups: [{ id: "g1" }],
});

describe("revOf", () => {
  it("reads revisions and ignores old version strings", () => {
    assert.equal(revOf("r1234"), 1234);
    assert.equal(revOf("t17000.5-g1.2"), null);
    assert.equal(revOf(null), null);
  });
});

describe("applyTermsDelta", () => {
  it("replaces changed rows, drops removed ones and moves the version on", () => {
    const next = applyTermsDelta(pack(), {
      reset: false,
      rev: 15,
      columns,
      terms: [["t2", "cc", "", "Cough", null, null, null, 9, null], ["t3", "dx", "", "Asthma", null, null, null, 1, null]],
      groups: [],
      removed: { terms: ["t1"], groups: ["g1"] },
    });
    assert.ok(next);
    if (!next) return;
    assert.equal(next.version, "r15");
    assert.deepEqual(next.terms.map((r) => [r[0], r[7]]), [["t2", 9], ["t3", 1]]);
    assert.deepEqual(next.groups, []);
  });

  it("asks for the full pack when the columns changed", () => {
    assert.equal(applyTermsDelta(pack(), { reset: false, rev: 11, columns: [...columns, "x"], terms: [], groups: [], removed: { terms: [], groups: [] } }), null);
  });
});
