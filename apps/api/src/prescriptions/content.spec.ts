import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addDays, ContentError, parseContentV2, toLegacy, type RxContentV2 } from "./content";

const empty = (): RxContentV2 => ({
  schemaVersion: 2,
  cc: [],
  hx: [],
  oe: { vitals: {}, findings: [] },
  inv: [],
  dx: [],
  rx: [],
  plan: [],
  physio: [],
  diet: [],
  adv: [],
  fu: null,
  groupsApplied: [],
});

const full = (): RxContentV2 => ({
  schemaVersion: 2,
  cc: [{ label: "Fever", duration: { value: 3, unit: "d" }, note: "evening" }, { label: "Knee pain", side: "L", termId: "t1" }],
  hx: [{ subType: "medical", label: "DM", fields: { since: "5 y" } }],
  oe: { vitals: { bp: "120/80", pulse: "72" }, findings: [{ label: "Anaemia", value: "mild" }] },
  inv: [{ label: "CBC", mode: "advised" }, { label: "RBS", mode: "report", date: "2026-12-10", value: "9.1", unit: "mmol/L", ref: [4, 7.8], flag: "H" }],
  dx: [{ label: "Viral fever", code: "B34.9", status: "provisional" }],
  rx: [
    {
      medicineId: "m1",
      brand: "Napa",
      generic: "Paracetamol",
      form: "tab",
      strength: "500 mg",
      dose: "1+1+1",
      unit: "tablet",
      timing: "after food",
      duration: "5 days",
      note: "if fever",
      doseSource: "manual",
      confirmed: false,
    },
  ],
  plan: [{ label: "Rest" }],
  physio: [],
  diet: [],
  adv: [{ label: "Drink plenty of water", labelBn: "বেশি করে পানি পান করুন" }, { label: "Avoid oily food", note: "1 week" }],
  fu: { days: 7, texts: ["জ্বর বাড়লে আসবেন"] },
  groupsApplied: ["g1"],
  custom: { notes: [{ label: "Bring old reports" }] },
  specialty: { cardiology: { nyha: "II" } },
});

describe("parseContentV2", () => {
  it("keeps a full, valid prescription as it is", () => {
    assert.deepEqual(parseContentV2(full()), full());
  });

  it("keeps teeth, sides and the next plan, and drops teeth that do not exist", () => {
    const c = empty();
    c.cc = [{ label: "Toothache", teeth: ["UR6", "LLC"] }];
    c.dx = [{ label: "Fracture", status: "confirmed", side: "L" }];
    c.inv = [{ label: "X-ray knee", mode: "advised", side: "B" }];
    c.plan = [
      { label: "Plaster", date: "2026-12-21", note: "6 weeks", nextPlan: "Remove", nextDate: "2027-02-01" },
      { label: "SWD", kind: "physio", duration: { value: 2, unit: "w" } },
    ];
    assert.deepEqual(parseContentV2(c), c);
    assert.equal(parseContentV2({ ...c, cc: [{ label: "x", teeth: ["UR9", 6, "<b>"] }] }).cc[0].teeth, undefined);
    const t = toLegacy(c, "2026-12-21");
    assert.equal(t.chiefComplaint, "Toothache (UR6 LLC)");
    assert.equal(t.diagnosis, "Fracture (left)");
    assert.equal(t.advice, "Plaster, 21/12/2026 (6 weeks; Next: Remove, 01/02/2027)\nSWD, 2 weeks");
  });

  it("keeps physiotherapy and the diet chart, and writes them as advice for old readers", () => {
    const c = empty();
    c.physio = [{ label: "SWD", region: "Knee", side: "R", dose: "10 min", frequency: "Once daily", duration: { value: 2, unit: "w" }, note: "stop if painful" }];
    c.diet = [
      { label: "Ruti", labelBn: "রুটি", meal: "breakfast", time: "08:00", amount: "2", unit: "piece" },
      { label: "Rice", meal: "lunch", amount: "1", unit: "cup" },
    ];
    assert.deepEqual(parseContentV2(c), c);
    const t = toLegacy(c, "2026-12-27");
    assert.equal(t.advice, "Physiotherapy: SWD: Knee (right), 10 min, Once daily, 2 weeks (stop if painful)\nBreakfast (08:00): Ruti 2 piece\nLunch: Rice 1 cup");
    assert.match(t.adviceBn, /রুটি 2 piece/);
    const bad = parseContentV2({ ...c, diet: [{ label: "Rice", meal: "<b>", time: "25:99" }, { meal: "lunch" }], physio: [{ region: "Knee" }] });
    assert.deepEqual(bad.diet, [{ label: "Rice", meal: "breakfast" }]);
    assert.deepEqual(bad.physio, []);
  });

  it("keeps an empty prescription as it is", () => {
    assert.deepEqual(parseContentV2(empty()), empty());
  });

  it("rejects what is not v2 content", () => {
    assert.throws(() => parseContentV2(null), ContentError);
    assert.throws(() => parseContentV2([]), ContentError);
    assert.throws(() => parseContentV2({ ...empty(), schemaVersion: 1 }), /schemaVersion must be 2/);
  });

  it("fills missing sections and drops unknown keys", () => {
    const out = parseContentV2({ schemaVersion: 2, cc: [{ label: "Cough", evil: "<script>" }], extra: 1 });
    assert.deepEqual(out, { ...empty(), cc: [{ label: "Cough" }] });
  });

  it("drops items without a label and medicines without a brand", () => {
    const out = parseContentV2({ ...empty(), dx: [{ label: "  " }, { label: "Asthma" }, "x"], rx: [{ generic: "Paracetamol" }] });
    assert.deepEqual(out.dx, [{ label: "Asthma", status: "confirmed" }]);
    assert.deepEqual(out.rx, []);
  });

  it("keeps alternates and dose steps, drops empty ones, and defaults the step joiner", () => {
    const line = { ...full().rx[0] };
    const out = parseContentV2({
      ...empty(),
      rx: [
        {
          ...line,
          alternates: [{ brand: "Ace", generic: "Paracetamol", form: "tab", strength: "500 mg", junk: 1 }, { generic: "no brand" }],
          steps: [
            { dose: "1+0+1", unit: "tablet", timing: "", duration: "7d" },
            { joiner: " তারপর ", med: { brand: "Napa Extra", form: "tab" }, dose: "0+0+1", unit: "tablet", timing: "", duration: "1m" },
            "x",
          ],
        },
      ],
    });
    assert.deepEqual(out.rx[0].alternates, [{ brand: "Ace", generic: "Paracetamol", form: "tab", strength: "500 mg" }]);
    assert.deepEqual(out.rx[0].steps, [
      { joiner: "এরপর", dose: "1+0+1", unit: "tablet", timing: "", duration: "7d" },
      { joiner: "তারপর", med: { brand: "Napa Extra", generic: "", form: "tab", strength: "" }, dose: "0+0+1", unit: "tablet", timing: "", duration: "1m" },
    ]);
    const legacy = toLegacy(out, "2026-12-23").lines[0];
    assert.equal(legacy.brand, "tab Napa / tab Ace 500 mg");
    assert.equal(legacy.instructions, "if fever; এরপর, 1+0+1 tablet, 7d, তারপর, tab Napa Extra: 0+0+1 tablet, 1m");
  });

  it("defaults or drops bad enum values", () => {
    const out = parseContentV2({
      ...empty(),
      hx: [{ label: "X", subType: "nope", fields: { a: 1, "": "y" } }],
      inv: [{ label: "CBC", mode: "weird", flag: "Z", date: "16/12/2026", ref: [1] }],
      cc: [{ label: "Pain", side: "up", duration: { value: -1, unit: "d" } }],
    });
    assert.deepEqual(out.hx, [{ label: "X", subType: "other", fields: { a: "1" } }]);
    assert.deepEqual(out.inv, [{ label: "CBC", mode: "advised" }]);
    assert.deepEqual(out.cc, [{ label: "Pain" }]);
  });

  it("caps long text and long lists", () => {
    const out = parseContentV2({ ...empty(), adv: Array.from({ length: 150 }, (_, i) => ({ label: `a${i}`, note: "x".repeat(5000) })) });
    assert.equal(out.adv.length, 100);
    assert.equal(out.adv[0].note?.length, 1000);
  });

  it("keeps only known vitals and a sane follow-up", () => {
    const out = parseContentV2({ ...empty(), oe: { vitals: { bp: "130/90", mood: "ok" } }, fu: { days: 99999, texts: ["", "come back"] } });
    assert.deepEqual(out.oe.vitals, { bp: "130/90" });
    assert.deepEqual(out.fu, { texts: ["come back"] });
    assert.equal(parseContentV2({ ...empty(), fu: { texts: [] } }).fu, null);
  });
});

describe("toLegacy", () => {
  it("fills every legacy field from a full prescription", () => {
    const l = toLegacy(full(), "2026-12-16");
    assert.equal(l.chiefComplaint, "Fever for 3 days (evening)\nKnee pain (left)");
    assert.equal(l.diagnosis, "Viral fever [B34.9] (provisional)");
    assert.equal(l.advice, "Rest\nDrink plenty of water\nAvoid oily food (1 week)");
    assert.equal(l.adviceBn, "Rest\nবেশি করে পানি পান করুন\nAvoid oily food (1 week)\nজ্বর বাড়লে আসবেন");
    assert.equal(l.followUpDate, "2026-12-23");
    assert.deepEqual(l.lines, [
      {
        medicineId: "m1",
        brand: "tab Napa",
        generic: "Paracetamol",
        strength: "500 mg",
        dose: "1+1+1 tablet",
        frequency: "after food",
        duration: "5 days",
        instructions: "if fever",
        instructionsBn: "if fever",
      },
    ]);
  });

  it("gives empty fields for an empty prescription", () => {
    assert.deepEqual(toLegacy(empty(), "2026-12-16"), {
      chiefComplaint: "",
      diagnosis: "",
      advice: "",
      adviceBn: "",
      followUpDate: "",
      lines: [],
    });
  });

  it("prefers a follow-up date over a day count", () => {
    assert.equal(toLegacy({ ...empty(), fu: { date: "2027-01-05", days: 7, texts: [] } }, "2026-12-16").followUpDate, "2027-01-05");
  });

  it("adds days across month and year ends", () => {
    assert.equal(addDays("2026-12-30", 3), "2027-01-02");
    assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  });
});

describe("marker colours", () => {
  it("keeps the name's and the note's colour apart, in every section", () => {
    const hl = { name: "#FFF176", note: "#bbdefb" };
    const c = parseContentV2({ schemaVersion: 2, cc: [{ label: "Fever", note: "at night", hl }], rx: [{ brand: "Napa", hl: { name: "#c8e6c9" } }], custom: { x: [{ label: "A", hl }] } });
    assert.deepEqual(c.cc[0].hl, { name: "#fff176", note: "#bbdefb" });
    assert.deepEqual(c.rx[0].hl, { name: "#c8e6c9" });
    assert.deepEqual(c.custom?.x[0].hl, { name: "#fff176", note: "#bbdefb" });
  });

  it("drops anything that is not a plain colour", () => {
    const c = parseContentV2({ schemaVersion: 2, cc: [{ label: "Fever", hl: { name: "red;background:url(x)", note: 5 } }, { label: "Cough", hl: "yellow" }] });
    assert.ok(!("hl" in c.cc[0]) && !("hl" in c.cc[1]));
  });
});
