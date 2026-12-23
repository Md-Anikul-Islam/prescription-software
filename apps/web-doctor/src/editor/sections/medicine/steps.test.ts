import assert from "node:assert/strict";
import { test } from "node:test";
import type { RxLine } from "../../content.ts";
import { addAlternate, addStep, DEFAULT_JOINER, medsOfLine, promoteAlternate, removeAlternate, removeStep, stepAsLine, stepPatch, updateStep } from "./steps.ts";

const napa = (): RxLine => ({
  medicineId: "m-napa",
  brand: "Napa",
  generic: "Paracetamol",
  form: "tab",
  strength: "500 mg",
  dose: "1+1+1",
  unit: "tablet",
  timing: "after_food",
  duration: "5d",
  note: "জ্বর থাকলে",
  doseSource: "manual",
  confirmed: true,
});
const ace = { medicineId: "m-ace", brand: "Ace", generic: "Paracetamol", form: "tab", strength: "500 mg" };

test("a new step is led by এরপর and carries the last unit and When", () => {
  const line = napa();
  line.steps = addStep(line);
  assert.deepEqual(line.steps, [{ joiner: DEFAULT_JOINER, dose: "", unit: "tablet", timing: "after_food", duration: "" }]);
  line.steps = updateStep(line, 0, { unit: "capsule", timing: "bedtime" });
  assert.equal(addStep(line)[1].unit, "capsule");
  assert.equal(addStep(line)[1].timing, "bedtime");
});

test("a step reads as a line of its own medicine, and only its sig is written back", () => {
  const line = napa();
  line.alternates = [ace];
  line.steps = [{ joiner: "তারপর", med: { brand: "Napa Extra", generic: "Paracetamol + Caffeine", form: "tab", strength: "500 mg+65 mg" }, dose: "0+0+1", unit: "tablet", timing: "", duration: "1m" }];
  const view = stepAsLine(line, line.steps[0]);
  assert.equal(view.brand, "Napa Extra");
  assert.equal(view.medicineId, undefined);
  assert.equal(view.dose, "0+0+1");
  assert.equal(view.note, undefined, "the main line's remarks are not the step's");
  assert.equal(view.alternates, undefined);
  assert.deepEqual(stepPatch({ dose: "1+0+1", confirmed: true, brand: "X" }), { dose: "1+0+1" });
  const plain = stepAsLine(line, { joiner: "এরপর", dose: "1", unit: "tablet", timing: "", duration: "" });
  assert.equal(plain.brand, "Napa");
});

test("removing the last step or alternate leaves the field unset", () => {
  const line = napa();
  line.steps = addStep(line);
  assert.equal(removeStep(line, 0), undefined);
  line.alternates = [ace];
  assert.equal(removeAlternate(line, 0), undefined);
});

test("alternates skip the main medicine and repeats", () => {
  const line = napa();
  assert.deepEqual(addAlternate(line, { brand: "napa", generic: "", form: "tab", strength: "500mg" }), []);
  line.alternates = addAlternate(line, ace);
  assert.deepEqual(addAlternate(line, { ...ace }), [ace]);
  assert.equal(line.alternates.length, 1);
});

test("promoting an alternate swaps it with the main medicine", () => {
  const line = napa();
  line.alternates = [ace];
  const p = promoteAlternate(line, 0);
  assert.equal(p.brand, "Ace");
  assert.deepEqual(p.alternates, [{ medicineId: "m-napa", brand: "Napa", generic: "Paracetamol", form: "tab", strength: "500 mg" }]);
});

test("a line names its main, alternate and step medicines once each", () => {
  const line = napa();
  line.alternates = [ace];
  line.steps = [{ joiner: "এরপর", med: ace, dose: "1", unit: "tablet", timing: "", duration: "" }];
  assert.deepEqual(medsOfLine(line).map((m) => m.brand), ["Napa", "Ace"]);
});
