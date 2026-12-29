import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fold, INSIDE, matchText, NO_MATCH, STARTS, textQuery, WORD } from "./textMatch.ts";

const match = (label: string, q: string) => matchText(fold(label), textQuery(q));

describe("text match", () => {
  it("finds Back pain by back, pain and back pain", () => {
    assert.equal(match("Back pain", "back"), STARTS);
    assert.equal(match("Back pain", "back pain"), STARTS);
    assert.equal(match("Back pain", "pain"), WORD);
    assert.equal(match("Back pain", "pain back"), WORD);
    assert.equal(match("Back pain", "ain"), INSIDE);
    assert.equal(match("Back pain", "pain knee"), NO_MATCH);
  });

  it("finds by a single letter, Bangla too", () => {
    assert.equal(match("Back pain", "b"), STARTS);
    assert.equal(match("Back pain", "p"), WORD);
    assert.equal(match("পানি বেশি খাবেন", "ব"), WORD);
  });

  it("treats separators alike but keeps decimals", () => {
    assert.equal(match("X-Ray Chest (P/A)", "x ray"), STARTS);
    assert.equal(match("H.pylori", "pylori"), WORD);
    assert.equal(match("Dose 0.5 mg", "0.5"), WORD);
    assert.equal(match("Dose 0.5 mg", "5"), INSIDE);
    assert.equal(match("Back pain", " - "), NO_MATCH);
  });
});
