import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { GroupSection } from "./apply.ts";
import { searchTemplates } from "./search.ts";

const t = (name: string, section: GroupSection, adv: string[] = ["Rest"]) => ({ name, section, content: { adv: adv.map((label) => ({ label })) } });
const label = (s: GroupSection) => (s === "all" ? "All sections" : s === "adv" ? "Advice" : s);
const list = [t("Adult viral fever", "all"), t("Viral advice", "adv", ["Drink water"]), t("Diet", "adv", ["Low salt"])];
const names = (q: string) => searchTemplates(list, q, label).map((x) => x.name);

describe("searchTemplates", () => {
  it("lists section groups with whole templates", () => {
    assert.deepEqual(names(""), ["Adult viral fever", "Viral advice", "Diet"]);
  });
  it("puts names that start with the query first", () => {
    assert.deepEqual(names("viral"), ["Viral advice", "Adult viral fever"]);
  });
  it("finds by item and by section name", () => {
    assert.deepEqual(names("low salt"), ["Diet"]);
    assert.deepEqual(names("advice"), ["Viral advice", "Adult viral fever", "Diet"]);
  });
  it("is empty when nothing matches", () => {
    assert.deepEqual(names("zzz"), []);
  });
});
