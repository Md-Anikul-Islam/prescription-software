import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { profileFromPadLayout } from "../../../api/src/print-profiles/pad-layout.ts";
import { FIELD_TOKENS, normalizeConfig } from "./defaults.ts";
import { pickDefault } from "./pick.ts";
import { qrSvg } from "./qr.ts";

describe("a moved page setting", () => {
  // The API writes the config, this app reads it: what was set must survive the reading.
  const raw = profileFromPadLayout(
    { body: { leftRatio: 0.3, leftBlocks: ["advice", "history"] }, patientStrip: { fields: { weight: false } } },
    { paperDefault: "a4", padAccent: "#1f4e9b" },
  );
  const c = normalizeConfig(JSON.parse(JSON.stringify(raw)));

  it("keeps page, bands and split", () => {
    assert.deepEqual([c.page.paper, c.page.accent, c.page.fontSize, c.page.fontUnit], ["A4", "#1f4e9b", 12.5, "px"]);
    assert.deepEqual(c.page.margin, raw.page.margin);
    assert.deepEqual(c.header.cells, raw.header.cells);
    assert.deepEqual(c.footer.cells, raw.footer.cells, "the footer keeps its signature");
    assert.deepEqual(c.body.split, { v: 30, u: "pct" });
  });

  it("shows the same sections and patient fields, and no others", () => {
    assert.deepEqual(c.body.sections.map((s) => [s.id, s.show, s.column]), raw.body.sections.map((s) => [s.id, s.show, s.column]));
    assert.deepEqual(c.patient.fields.filter((f) => f.show).map((f) => f.key), ["name", "id", "age", "sex", "date"]);
  });

  it("uses only fields the printer knows", () => {
    const known = new Set(FIELD_TOKENS.map((t) => t.key));
    const used = [...raw.header.cells, ...raw.footer.cells].flatMap((h) => [...h.matchAll(/\{\{([\w.]+)\}\}/g)].map((m) => m[1]));
    assert.ok(used.length > 10);
    assert.deepEqual(used.filter((k) => !known.has(k)), []);
  });
});

describe("pickDefault", () => {
  const shared = { id: "s", doctorId: null, isDefault: true };
  const own = { id: "o", doctorId: "d", isDefault: true };
  const other = { id: "x", doctorId: "d", isDefault: false };
  it("takes the doctor's own default first, in any order", () => assert.equal(pickDefault([shared, other, own])?.id, "o"));
  it("falls back to the admin's", () => assert.equal(pickDefault([other, shared])?.id, "s"));
  it("is null when neither is there", () => assert.equal(pickDefault([other]), null));
});

describe("qrSvg", () => {
  it("draws nothing without text", () => assert.equal(qrSvg(""), ""));
  it("draws a share link, never the link itself", () => {
    const svg = qrSvg("https://clinic.example/?token=0123456789abcdef0123456789abcdef");
    assert.match(svg, /^<svg class="pp-qr"/);
    assert.doesNotMatch(svg, /token|http/);
  });
});
