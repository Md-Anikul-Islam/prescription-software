import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cleanGroupItems } from "./group-items";
import { csvChanges, mergeTermMeta, parseTermsCsv, termsToCsv } from "./term-csv";

const term = {
  section: "cc",
  specialty: "cardiology",
  label: "Chest pain",
  labelBn: "বুকে ব্যথা",
  code: "",
  subType: "",
  score: 40,
  isActive: true,
  meta: { synonyms: ["chest ache", "angina"], sided: true, cancerType: "x" },
};

describe("term CSV", () => {
  it("round-trips synonyms and sided, and changes nothing on the same term", () => {
    const parsed = parseTermsCsv(termsToCsv([term]));
    assert.equal(parsed.errors.length, 0);
    assert.equal(parsed.rows[0].label, "Chest pain");
    assert.deepEqual(parsed.rows[0].details.synonyms, ["chest ache", "angina"]);
    assert.deepEqual(csvChanges(term, parsed.rows[0]), {});
  });

  it("leaves alone the columns the file does not have", () => {
    const [row] = parseTermsCsv("section,specialty,label,score\ncc,cardiology,Chest pain,60\n").rows;
    assert.deepEqual(csvChanges(term, row), { score: 60 });
  });

  it("keeps details the admin does not edit", () => {
    assert.deepEqual(mergeTermMeta(term.meta, { unit: "mg" }), { cancerType: "x", unit: "mg" });
    const [row] = parseTermsCsv("section,specialty,label,synonyms\ncc,,Chest pain,\n").rows;
    assert.deepEqual(csvChanges(term, row).meta, { sided: true, cancerType: "x" });
  });

  it("reads quoted line breaks and keeps formulas as text", () => {
    const odd = { ...term, label: "=SUM(A1)", labelBn: "a\nb, c" };
    const csv = termsToCsv([odd]);
    assert.ok(csv.includes("'=SUM(A1)"));
    const [row] = parseTermsCsv(csv).rows;
    assert.equal(row.label, "=SUM(A1)");
    assert.equal(row.labelBn, "a\nb, c");
  });

  it("rejects an unknown section, a bad score and a repeated row", () => {
    assert.match(parseTermsCsv("section,specialty,label\nnope,,Fever\n").errors[0], /unknown section/);
    assert.match(parseTermsCsv("section,specialty,label,refLow\ninv,,Hb,12\n").errors[0], /refHigh/);
    assert.match(parseTermsCsv("section,specialty,label,score\ncc,,Fever,500\n").errors[0], /score/);
    assert.match(parseTermsCsv("section,specialty,label\ncc,,Fever\ncc,,fever\n").errors[0], /twice/);
  });
});

describe("preset group lines", () => {
  const med = { label: "Testa", kind: "med", brand: "Testa", medicineId: "m1", dose: "1+0+1" };
  it("keeps section groups as plain labels", () => {
    assert.deepEqual(cleanGroupItems([{ label: "Rest", kind: "adv", section: "adv" }], "adv"), [{ label: "Rest" }]);
    assert.throws(() => cleanGroupItems([med], "cc"), /medicine/);
  });
  it("takes medicines, advice and follow-up in a medicine group", () => {
    assert.deepEqual(cleanGroupItems([med, { label: "Rest", kind: "adv" }], "rx").map((i) => i.kind), ["med", "adv"]);
    assert.throws(() => cleanGroupItems([{ label: "Rest" }], "rx"), /medicine group/);
  });
  it("takes physiotherapy and diet lines in a template", () => {
    const out = cleanGroupItems([{ label: "SWD", section: "physio" }, { label: "Rice", section: "diet" }], "all");
    assert.deepEqual(out.map((i) => i.section), ["physio", "diet"]);
  });
  it("tags every template line with its section", () => {
    const out = cleanGroupItems([{ label: "Fever", section: "cc" }, med, { label: "Rest", kind: "adv" }], "all");
    assert.deepEqual(out.map((i) => i.section), ["cc", "rx", "adv"]);
    assert.throws(() => cleanGroupItems([{ label: "Fever" }], "all"), /section/);
  });
});
