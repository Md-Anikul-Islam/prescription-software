import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { emptyContent, type HxItem } from "../../content.ts";
import { formatHistory } from "./format.ts";

const lines = (hx: HxItem[]) => formatHistory({ ...emptyContent(), hx }, "2026-12-22").map((g) => [g.label, g.lines.map((l) => l.text)]);

describe("history on the pad", () => {
  it("writes a drug history line as the Rx pad does, without the stored generic", () => {
    const hx: HxItem[] = [
      { subType: "drug", label: "Tab. Metformin 500 mg", fields: { generic: "Metformin", medicineId: "m1", dose: "1+0+1", since: "6m", stillTaking: "false" } },
      { subType: "drug", label: "Tab. Amlodipine 5 mg", fields: { dose: "0+0+1", stillTaking: "true" } },
    ];
    assert.deepEqual(lines(hx), [["Drug", ["Tab. Metformin 500 mg, 1+0+1, 6 m, stopped", "Tab. Amlodipine 5 mg, 0+0+1"]]]);
  });

  it("writes past medical, surgical, allergy and personal history", () => {
    const hx: HxItem[] = [
      { subType: "medical", label: "DM", fields: { status: "controlled", since: "6y" } },
      { subType: "medical", label: "HTN", fields: { status: "absent", since: "2y" } },
      { subType: "surgical", label: "Caesarean section", fields: { when: "2019", where: "DMCH" } },
      { subType: "allergy", label: "Penicillin", fields: { reaction: "rash" } },
      { subType: "personal", label: "Smoker", fields: { amount: "10/day", since: "5y" } },
    ];
    assert.deepEqual(lines(hx), [
      ["Medical", ["DM, controlled, 6 y", "HTN: absent"]],
      ["Surgical", ["Caesarean section, 2019, DMCH"]],
      ["Allergy", ["Penicillin, rash"]],
      ["Personal", ["Smoker, 10/day, 5 y"]],
    ]);
  });

  it("writes an investigation history line with result and date", () => {
    const hx: HxItem[] = [{ subType: "investigation", label: "HbA1c", fields: { result: "8.2", unit: "%", date: "2026-08-10", flag: "H" } }];
    assert.deepEqual(lines(hx), [["Investigation", ["HbA1c 8.2 %, 10/08/2026"]]]);
  });
});
