import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { HxItem, InvItem } from "../../content.ts";
import { defaultInvTicks, drugLines, historyDrug, invToHistory } from "./transfer.ts";

describe("moving between sections", () => {
  it("moves an investigation report to history with its result", () => {
    const report: InvItem = { label: "HbA1c", mode: "report", value: "8.2", unit: "%", date: "2026-08-10", flag: "H", note: "private lab" };
    assert.deepEqual(invToHistory(report), {
      subType: "investigation",
      label: "HbA1c",
      fields: { result: "8.2", unit: "%", date: "2026-08-10", flag: "H" },
      note: "private lab",
    });
    assert.deepEqual(defaultInvTicks([{ label: "CBC", mode: "advised" }, report]), [0, 1]);
  });

  it("copies a drug history line as the same medicine", () => {
    const picked: HxItem = {
      subType: "drug",
      label: "Tab. Amlodipine 5 mg",
      fields: { brand: "Amlodipine", form: "Tablet", strength: "5 mg", generic: "Amlodipine", medicineId: "m1", dose: "0+0+1" },
    };
    assert.deepEqual(historyDrug(picked), { id: "m1", brand: "Amlodipine", generic: "Amlodipine", form: "Tablet", strength: "5 mg", dose: "0+0+1" });
    const typed: HxItem = { subType: "drug", label: "Some herbal syrup", fields: { stillTaking: "false" } };
    assert.deepEqual(historyDrug(typed), { brand: "Some herbal syrup", generic: "", form: "", strength: "", dose: "" });
    assert.deepEqual(
      drugLines([picked, { subType: "medical", label: "DM", fields: {} }, typed]).map((l) => [l.index, l.ticked]),
      [[0, true], [2, false]],
    );
  });
});
