import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isPack, mergeResults, PACK_FORMAT, parseFile, parsePack, targetFromPath, toPacks } from "./preset-parse";

describe("targetFromPath", () => {
  it("reads terms, groups and sheet lists from preset folders", () => {
    assert.deepEqual(targetFromPath("s3_prod/preset/cardiology/chief_complaints/1.json"), { kind: "terms", specialty: "cardiology", section: "cc" });
    assert.deepEqual(targetFromPath("preset/e.n.t/advice_groups.json"), { kind: "groups", specialty: "e.n.t", section: "adv" });
    assert.deepEqual(targetFromPath("local/preset/rheumatology/dmard/drugs.json"), {
      kind: "terms",
      specialty: "rheumatology",
      section: "sheet",
      subType: "rheumatology.dmard.drugs",
    });
    assert.equal(targetFromPath("preset/medicines/medicines.json").kind, "skip");
  });
});

describe("merging timestamped files", () => {
  it("keeps every label once with its highest score", () => {
    const t = targetFromPath("preset/cardiology/chief_complaints/1.json");
    const a = parseFile([{ name: "Chest pain", score: 1 }, { name: "Palpitation", score: 0 }], t, "a");
    const b = parseFile([{ name: "chest  pain", score: 4 }], t, "b");
    const m = mergeResults([a, b]);
    assert.deepEqual(
      m.terms.map((x) => [x.label, x.score]).sort(),
      [["Palpitation", 0], ["chest pain", 4]],
    );
  });
});

describe("preset packs", () => {
  const raw = mergeResults([
    parseFile([{ name: "Fever", score: 2 }, { name: "বেশি করে পানি পান করুন", score: 1 }], { kind: "terms", specialty: "medicine", section: "adv" }),
    parseFile([{ _id: "u1", name: "Bulky", score: 3 }], { kind: "terms", specialty: "gynecology", section: "sheet", subType: "gynecology.uterus" }),
    parseFile([{ code: "T1", name: "T1: small", cancerType: "prostate", score: 0 }], { kind: "terms", specialty: "oncology", section: "sheet", subType: "oncology.tumor" }),
    parseFile([{ name: "Advices (OSA)", score: 10, advices: [{ name: "ওজন কমাবেন।" }, { name: "Sleep on the side" }] }], { kind: "groups", specialty: "e.n.t", section: "adv" }),
  ]);

  it("writes one pack per specialty", () => {
    const packs = toPacks(raw);
    assert.deepEqual(packs.map((p) => p.specialty), ["e.n.t", "gynecology", "medicine", "oncology"]);
    assert.ok(packs.every(isPack));
    const onc = packs.find((p) => p.specialty === "oncology")!;
    assert.deepEqual(onc.terms.sheet, [{ label: "T1: small", score: 0, code: "T1", subType: "oncology.tumor", meta: { cancerType: "prostate" } }]);
    // Bangla needs no labelBn in the file: it is derived again on import.
    assert.deepEqual(packs.find((p) => p.specialty === "medicine")!.terms.adv, [
      { label: "Fever", score: 2 },
      { label: "বেশি করে পানি পান করুন", score: 1 },
    ]);
  });

  it("reads back exactly what it wrote", () => {
    const packs = toPacks(raw);
    const again = toPacks(mergeResults(packs.map((p) => parsePack(p))));
    assert.deepEqual(again, packs);
  });

  it("derives Bangla and reports unknown sections", () => {
    const r = parsePack({
      format: PACK_FORMAT,
      specialty: "Medicine",
      terms: { adv: [{ label: "ওজন কমাবেন", score: 1 }], zz: [{ label: "x", score: 0 }] } as never,
      groups: [],
    });
    assert.equal(r.terms[0].labelBn, "ওজন কমাবেন");
    assert.equal(r.terms[0].specialty, "medicine");
    assert.deepEqual(r.skipped.map((s) => s.reason), ['unknown section "zz"']);
  });
});
