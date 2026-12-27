import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { reportPatch } from "../editor/sections/investigation/model.ts";
import { rankTerms } from "../editor/sections/shared/rankTerms.ts";
import { gridVitals, normalizeSettings, termDetails } from "./clinicalRules.ts";

const builtIn = [
  { key: "height", label: "Height", unit: "cm" },
  { key: "weight", label: "Weight", unit: "kg" },
  { key: "bmi", label: "BMI", unit: "", computed: true },
  { key: "bp", label: "BP", unit: "mmHg" },
  { key: "pulse", label: "Pulse", unit: "/min" },
];
const vital = (key: string, x: object = {}) => ({ key, label: key.toUpperCase(), unit: "other", placeholder: "", enabled: true, ...x });

describe("clinical settings", () => {
  it("keeps valid follow-up days once, in order", () => {
    assert.deepEqual(normalizeSettings({ followUpDays: [30, 7, 7, 0, 400] }).followUpDays, [7, 30]);
    assert.deepEqual(normalizeSettings(null), { followUpDays: [], vitals: [] });
  });

  it("lays out the vitals in the admin's order with the built-in units", () => {
    const grid = gridVitals(builtIn, [vital("bp", { placeholder: "120/80" }), vital("weight"), vital("height"), vital("pulse", { enabled: false })]);
    assert.deepEqual(grid.map((v) => v.key), ["bp", "weight", "height", "bmi"]);
    assert.equal(grid[0].unit, "mmHg");
    assert.equal(grid[0].placeholder, "120/80");
  });

  it("keeps a hidden vital that has a value, and the built-in grid without settings", () => {
    assert.deepEqual(gridVitals(builtIn, [vital("bp"), vital("pulse", { enabled: false })], { pulse: "80" }).map((v) => v.key), ["bp", "pulse"]);
    assert.deepEqual(gridVitals(builtIn, []), builtIn);
  });
});

describe("term details", () => {
  it("reads what the admin wrote", () => {
    const d = termDetails({ synonyms: [" Pyrexia "], unit: "g/dL", refLow: "12", refHigh: "16", sided: true });
    assert.deepEqual(d.synonyms, ["Pyrexia"]);
    assert.deepEqual(d.ref, [12, 16]);
    assert.equal(termDetails({ refLow: "", refHigh: "5" }).ref, null);
  });

  it("finds a preset by its synonym", () => {
    const hits = rankTerms([], [{ label: "Fever", synonyms: ["Pyrexia"] }], "pyrex");
    assert.equal(hits[0]?.label, "Fever");
  });

  it("flags a result only in the preset's unit", () => {
    const preset = { unit: "g/dL", ref: [12, 16] as [number, number] };
    const item = { label: "Hb", mode: "report" as const };
    assert.deepEqual(reportPatch(item, { value: "10" }, preset), { value: "10", unit: "g/dL", flag: "L" });
    assert.deepEqual(reportPatch({ ...item, value: "10", unit: "g/dL", flag: "L" }, { unit: "g/L" }, preset), { unit: "g/L", flag: undefined });
    assert.deepEqual(reportPatch(item, { value: "10" }), { value: "10" });
    assert.equal(reportPatch(item, { value: "" }, preset).flag, undefined);
  });
});
