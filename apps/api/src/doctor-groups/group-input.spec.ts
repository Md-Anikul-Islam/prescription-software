import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ContentError } from "../prescriptions/content";
import { cleanGroupUpsert, groupContent } from "./group-input";

const rx = {
  brand: "Napa",
  generic: "Paracetamol",
  form: "tab",
  strength: "500 mg",
  dose: "1+1+1",
  unit: "tablet",
  timing: "after food",
  duration: "5 days",
  doseSource: "manual",
  confirmed: false,
};

describe("groupContent", () => {
  it("keeps only the group's own section", () => {
    assert.deepEqual(groupContent("cc", { cc: [{ label: "Fever" }], dx: [{ label: "Flu" }] }), { cc: [{ label: "Fever" }] });
  });

  it("lets a medicine group carry advice and a follow-up", () => {
    const out = groupContent("rx", { rx: [rx], adv: [{ label: "Rest" }], fu: { days: 7, date: "2027-01-01", texts: [] }, dx: [{ label: "x" }] });
    assert.deepEqual(Object.keys(out).sort(), ["adv", "fu", "rx"]);
    assert.deepEqual(out.fu, { days: 7, texts: [] });
  });

  it("keeps a template's sections but not this visit's vitals, reports or dates", () => {
    const out = groupContent("all", {
      cc: [{ label: "Fever" }],
      oe: { vitals: { bp: "120/80" }, findings: [{ label: "Anaemia" }] },
      inv: [{ label: "CBC", mode: "advised" }, { label: "RBS", mode: "report", value: "9" }],
      fu: { date: "2027-01-01", texts: [] },
      groupsApplied: ["g1"],
    });
    assert.deepEqual(out, {
      cc: [{ label: "Fever" }],
      oe: { vitals: {}, findings: [{ label: "Anaemia" }] },
      inv: [{ label: "CBC", mode: "advised" }],
    });
  });

  it("lets an O/E group keep vitals", () => {
    assert.deepEqual(groupContent("oe", { oe: { vitals: { pulse: "72" }, findings: [] } }), { oe: { vitals: { pulse: "72" }, findings: [] } });
  });
});

describe("cleanGroupUpsert", () => {
  const ok = { id: "grp-12345678", section: "adv", name: "  Fever   advice ", content: { adv: [{ label: "Drink water" }] }, updatedAt: "2026-12-16T10:00:00Z" };

  it("accepts a valid group and tidies the name", () => {
    const g = cleanGroupUpsert(ok);
    assert.equal(g.name, "Fever advice");
    assert.equal(g.clientUpdatedAt.toISOString(), "2026-12-16T10:00:00.000Z");
  });

  it("rejects bad ids, sections, names and empty groups", () => {
    assert.throws(() => cleanGroupUpsert({ ...ok, id: "x" }), ContentError);
    assert.throws(() => cleanGroupUpsert({ ...ok, section: "zz" }), /section must be one of/);
    assert.throws(() => cleanGroupUpsert({ ...ok, name: "  " }), /needs a name/);
    assert.throws(() => cleanGroupUpsert({ ...ok, content: { cc: [{ label: "Fever" }] } }), /at least one item/);
    assert.throws(() => cleanGroupUpsert({ ...ok, updatedAt: "soon" }), /updatedAt/);
  });

  it("caps a clock far in the future", () => {
    const g = cleanGroupUpsert({ ...ok, updatedAt: "2099-01-01T00:00:00Z" });
    assert.ok(g.clientUpdatedAt.getTime() <= Date.now() + 86_400_000);
  });
});

describe("groupContent and one patient's data", () => {
  it("drops teeth, planned dates and specialty forms from a template", () => {
    const out = groupContent("all", {
      cc: [{ label: "Toothache", teeth: ["UR6"] }],
      plan: [{ label: "Plaster", date: "2026-12-21", nextPlan: "Remove", nextDate: "2027-02-01" }],
      specialty: { "gyne-history": { lmp: "2026-12-01" }, cardiology: { nyha: "II" } },
    });
    assert.deepEqual(out, { cc: [{ label: "Toothache" }], plan: [{ label: "Plaster", nextPlan: "Remove" }], specialty: { cardiology: { nyha: "II" } } });
  });
  it("keeps physiotherapy and diet, but not the dental chart, glasses or diet goals", () => {
    const physio = [{ label: "SWD", region: "Knee" }];
    const diet = [{ label: "Rice", meal: "lunch" }];
    assert.deepEqual(groupContent("all", { physio, diet, specialty: { "dental-chart": { UR6: "x" }, "eye-glass": { r_sph: "-1" }, "diet-goals": { weight: "70" } } }), { physio, diet });
    assert.deepEqual(groupContent("diet", { physio, diet }), { diet });
    assert.deepEqual(groupContent("physio", { physio, diet }), { physio });
  });
});
