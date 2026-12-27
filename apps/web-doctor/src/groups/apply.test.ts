import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RxContentV2, RxLine } from "../editor/content.ts";
import { applyGroup, contentForGroup, contentFromLabels, contentFromTemplate, groupItems, groupStatus, pickContent, removeGroup, summary } from "./apply.ts";

const empty = (): RxContentV2 => ({
  schemaVersion: 2,
  cc: [],
  hx: [],
  oe: { vitals: {}, findings: [] },
  inv: [],
  dx: [],
  rx: [],
  plan: [],
  adv: [],
  fu: null,
  groupsApplied: [],
});

const napa: RxLine = {
  brand: "Napa",
  generic: "Paracetamol",
  form: "tab",
  strength: "500 mg",
  dose: "1+1+1",
  unit: "tablet",
  timing: "after_food",
  duration: "5 days",
  doseSource: "group",
  confirmed: true,
};

describe("applyGroup", () => {
  it("adds items that are not there yet and records the group", () => {
    const base = { ...empty(), cc: [{ label: "Fever" }] };
    const r = applyGroup(base, { cc: [{ label: "fever" }, { label: "Cough" }] }, { groupId: "g1" });
    assert.deepEqual(r.content.cc.map((x) => x.label), ["Fever", "Cough"]);
    assert.equal(r.added, 1);
    assert.deepEqual(r.content.groupsApplied, ["g1"]);
    assert.deepEqual(base.cc, [{ label: "Fever" }], "the base prescription is not changed");
  });

  it("replaces only the group's own section", () => {
    const base = { ...empty(), rx: [{ ...napa, brand: "Ace" }], adv: [{ label: "Rest" }] };
    const r = applyGroup(base, { rx: [napa], adv: [{ label: "Drink water" }] }, { replace: "rx" });
    assert.deepEqual(r.content.rx.map((x) => x.brand), ["Napa"]);
    assert.deepEqual(r.content.adv.map((x) => x.label), ["Rest", "Drink water"]);
  });

  it("replaces a whole prescription but keeps this visit's vitals and reports", () => {
    const base: RxContentV2 = {
      ...empty(),
      cc: [{ label: "Old" }],
      oe: { vitals: { bp: "120/80" }, findings: [{ label: "Pallor" }] },
      inv: [{ label: "CBC", mode: "advised" }, { label: "RBS", mode: "report", value: "9" }],
      fu: { days: 3, texts: [] },
    };
    const r = applyGroup(base, { cc: [{ label: "New" }], fu: { days: 7, texts: [] } }, { replace: "all" });
    assert.deepEqual(r.content.cc, [{ label: "New" }]);
    assert.deepEqual(r.content.oe, { vitals: { bp: "120/80" }, findings: [] });
    assert.deepEqual(r.content.inv, [{ label: "RBS", mode: "report", value: "9" }]);
    assert.deepEqual(r.content.fu, { days: 7, texts: [] });
  });

  it("keeps the doctor's vitals and follow-up date when adding", () => {
    const base = { ...empty(), oe: { vitals: { pulse: "80" }, findings: [] }, fu: { date: "2027-01-05", texts: ["a"] } };
    const r = applyGroup(base, { oe: { vitals: { pulse: "72", bp: "110/70" }, findings: [] }, fu: { days: 7, texts: ["A", "b"] } });
    assert.deepEqual(r.content.oe.vitals, { pulse: "80", bp: "110/70" });
    assert.deepEqual(r.content.fu, { date: "2027-01-05", texts: ["a", "b"] });
  });

  it("does not record a group that added nothing", () => {
    const base = { ...empty(), dx: [{ label: "Asthma", status: "confirmed" as const }] };
    const r = applyGroup(base, { dx: [{ label: "asthma", status: "confirmed" }] }, { groupId: "g1" });
    assert.equal(r.added, 0);
    assert.deepEqual(r.content.groupsApplied, []);
  });
});

describe("picking items", () => {
  const g = { rx: [napa, { ...napa, brand: "Fexo", strength: "120 mg" }], adv: [{ label: "Rest" }], fu: { days: 7, texts: [] } };

  it("lists every item with a stable ref", () => {
    assert.deepEqual(groupItems(g).map((i) => i.ref), ["rx:0", "rx:1", "adv:0", "fu"]);
  });

  it("keeps only the ticked items", () => {
    assert.deepEqual(pickContent(g, new Set(["rx:1", "fu"])), { rx: [g.rx[1]], fu: { days: 7, texts: [] } });
    assert.deepEqual(pickContent(g), g);
  });
});

describe("contentForGroup", () => {
  it("leaves out what belongs to one patient: teeth, planned dates, specialty forms", () => {
    const c: RxContentV2 = {
      ...empty(),
      dx: [{ label: "Dental caries", status: "confirmed", teeth: ["UR6"], side: "L" }],
      plan: [{ label: "Root canal", date: "2026-12-24", nextPlan: "Crown", nextDate: "2027-01-02", teeth: ["UR6"] }],
      specialty: { "gyne-history": { lmp: "2026-12-01" }, cardiology: { nyha: "II" } },
    };
    const before = structuredClone(c);
    assert.deepEqual(contentForGroup(c, "all"), {
      dx: [{ label: "Dental caries", status: "confirmed", side: "L" }],
      plan: [{ label: "Root canal", nextPlan: "Crown" }],
      specialty: { cardiology: { nyha: "II" } },
    });
    assert.deepEqual(c, before);
  });

  const c: RxContentV2 = {
    ...empty(),
    cc: [{ label: "Fever" }],
    oe: { vitals: { bp: "120/80" }, findings: [{ label: "Pallor" }] },
    inv: [{ label: "CBC", mode: "advised" }, { label: "RBS", mode: "report", value: "9" }],
    rx: [napa],
    adv: [{ label: "Rest" }],
    fu: { date: "2027-01-05", days: 7, texts: [] },
    groupsApplied: ["x"],
  };

  it("takes one section for a section group", () => {
    assert.deepEqual(contentForGroup(c, "cc"), { cc: [{ label: "Fever" }] });
    assert.deepEqual(contentForGroup(c, "oe"), { oe: { vitals: { bp: "120/80" }, findings: [{ label: "Pallor" }] } });
  });

  it("lets a medicine group take advice and follow-up when asked", () => {
    assert.deepEqual(Object.keys(contentForGroup(c, "rx")), ["rx"]);
    assert.deepEqual(Object.keys(contentForGroup(c, "rx", { withExtras: true })), ["rx", "adv", "fu"]);
  });

  it("leaves this visit's vitals, reports and date out of a template", () => {
    const t = contentForGroup(c, "all");
    assert.deepEqual(t.oe, { vitals: {}, findings: [{ label: "Pallor" }] });
    assert.deepEqual(t.inv, [{ label: "CBC", mode: "advised" }]);
    assert.deepEqual(t.fu, { days: 7, texts: [] });
    assert.equal("groupsApplied" in t, false);
  });
});

describe("platform groups", () => {
  it("turns labels into each section's items", () => {
    assert.deepEqual(contentFromLabels("adv", [{ label: "Rest" }, { label: "বেশি পানি", labelBn: "বেশি পানি" }]), {
      adv: [{ label: "Rest" }, { label: "বেশি পানি" }],
    });
    assert.deepEqual(contentFromLabels("inv", [{ label: "CBC" }]), { inv: [{ label: "CBC", mode: "advised" }] });
    assert.deepEqual(contentFromLabels("fu", [{ label: "Bring reports" }]), { fu: { texts: ["Bring reports"] } });
  });

  it("turns a medicine group into pad lines", () => {
    const c = contentFromLabels("rx", [
      { label: "Napa", kind: "med", medicineId: "m1", brand: "Napa", generic: "Paracetamol", form: "Suspension", strength: "120 mg/5 mL", dose: "1 + 0 + 1", duration: "5 days" },
      { label: "No generic", kind: "med", brand: "No generic" },
      { label: "Rest", kind: "adv" },
      { label: "Bring reports", kind: "fu" },
    ]);
    assert.equal(c.rx?.length, 1);
    assert.deepEqual(
      { id: c.rx![0].medicineId, form: c.rx![0].form, unit: c.rx![0].unit, dose: c.rx![0].dose, duration: c.rx![0].duration },
      { id: "m1", form: "susp", unit: "teaspoon", dose: "1+0+1", duration: "5d" },
    );
    assert.deepEqual(c.adv, [{ label: "Rest" }]);
    assert.deepEqual(c.fu, { texts: ["Bring reports"] });
  });

  it("puts each template line in its own section", () => {
    const c = contentFromTemplate([
      { label: "Fever", section: "cc" },
      { label: "Rest", section: "adv" },
      { label: "Napa", kind: "med", section: "rx", brand: "Napa", generic: "Paracetamol", form: "Tablet" },
      { label: "Nowhere" },
    ]);
    assert.deepEqual(c.cc, [{ label: "Fever" }]);
    assert.deepEqual(c.adv, [{ label: "Rest" }]);
    assert.equal(c.rx?.[0].form, "tab");
    assert.equal(c.rx?.[0].confirmed, false);
  });

  it("summarises a group in one line", () => {
    assert.equal(summary({ dx: [{ label: "Viral fever", status: "confirmed" }], rx: [napa], adv: [{ label: "Rest" }] }), "Dx: Viral fever · 1 medicine · 1 advice");
  });
});

describe("groupStatus", () => {
  const group = { cc: [{ label: "Fever" }, { label: "Cough" }], rx: [napa], fu: { days: 7, texts: ["Come fasting"] } };

  it("counts what is already written", () => {
    assert.deepEqual(groupStatus(empty(), group), { written: 0, total: 5 });
    const base = { ...empty(), cc: [{ label: "fever " }], rx: [{ ...napa, dose: "1+0+1" }] };
    assert.deepEqual(groupStatus(base, group), { written: 2, total: 5 });
  });

  it("is complete right after applying", () => {
    const { content } = applyGroup(empty(), group);
    assert.deepEqual(groupStatus(content, group), { written: 5, total: 5 });
  });
});

describe("removeGroup", () => {
  it("takes out the group's items and keeps the rest", () => {
    const start = { ...empty(), cc: [{ label: "Headache" }], oe: { vitals: { pulse: "80" }, findings: [] } };
    const group = { cc: [{ label: "Fever" }], rx: [napa], fu: { days: 7, texts: ["Come fasting"] } };
    const applied = applyGroup(start, group, { groupId: "g1" }).content;
    const { content, removed } = removeGroup(applied, group, "g1");
    assert.equal(removed, 4);
    assert.deepEqual(content.cc, [{ label: "Headache" }]);
    assert.deepEqual(content.rx, []);
    assert.equal(content.fu, null);
    assert.deepEqual(content.oe.vitals, { pulse: "80" }, "vitals stay");
    assert.deepEqual(content.groupsApplied, []);
  });

  it("keeps a follow-up date the doctor set", () => {
    const base = { ...empty(), fu: { date: "2027-01-05", texts: ["Come fasting", "Bring reports"] } };
    const { content } = removeGroup(base, { fu: { texts: ["Come fasting"] } });
    assert.deepEqual(content.fu, { date: "2027-01-05", texts: ["Bring reports"] });
  });
});
