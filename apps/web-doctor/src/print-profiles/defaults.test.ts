import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { builtInConfig, customSection, defaultConfig, normalizeConfig, sectionParts } from "./defaults.ts";
import { resolveParts, TITLE_RULE } from "./style.ts";
import { convertFont, convertLen } from "./units.ts";

const signature = (c: ReturnType<typeof defaultConfig>) => c.body.sections.find((s) => s.kind === "builtin" && s.builtin === "signature");

/** A profile as v3 stored it: signature field in the footer, no signature section. */
function v3(cell = '<p style="text-align: right">{{doctor.signature}}</p><p style="text-align: right">{{doctor.name}}</p>') {
  const c = structuredClone(defaultConfig()) as unknown as Record<string, any>;
  c.version = 3;
  c.body.sections = c.body.sections.filter((s: { builtin?: string }) => s.builtin !== "signature");
  c.footer.cells[1] = cell;
  return c;
}

describe("signature kept in the profile", () => {
  it("keeps an image and drops anything else", () => {
    const url = "data:image/jpeg;base64,AAAA";
    assert.equal(normalizeConfig({ ...defaultConfig(), signature: url }).signature, url);
    assert.equal("signature" in normalizeConfig({ ...defaultConfig(), signature: "https://example.com/a.png" }), false);
    assert.equal("signature" in normalizeConfig({ ...defaultConfig(), signature: `${url}"onload=` }), false);
  });
});

describe("built-in layout", () => {
  it("uses the chamber's paper, A5 when not set", () => {
    assert.equal(builtInConfig("a4").page.paper, "A4");
    assert.equal(builtInConfig("a5").page.paper, "A5");
    assert.equal(builtInConfig(undefined).page.paper, "A5");
  });
});

describe("signature section", () => {
  it("is the last section of the right column by default", () => {
    const last = defaultConfig().body.sections.at(-1)!;
    assert.equal(last.id, "b-signature");
    assert.equal(last.column, 1);
    assert.equal(last.show, true);
  });

  it("moves a v3 footer signature into the body", () => {
    const c = normalizeConfig(v3());
    assert.equal(c.version, 5);
    assert.equal(signature(c)?.show, true);
    assert.equal(c.footer.cells[1], '<p style="text-align: right">{{doctor.name}}</p>');
  });

  it("keeps other text in the signature's paragraph", () => {
    const c = normalizeConfig(v3("<p>Signed: {{ doctor.signature }}</p>"));
    assert.equal(c.footer.cells[1], "<p>Signed: </p>");
  });

  it("stays off when the v3 profile printed no signature", () => {
    assert.equal(signature(normalizeConfig(v3("<p>{{doctor.name}}</p>")))?.show, false);
    const off = v3();
    off.footer.enabled = false;
    assert.equal(signature(normalizeConfig(off))?.show, false);
  });

  it("leaves a v5 profile as saved", () => {
    const c = defaultConfig();
    signature(c)!.show = false;
    c.footer.cells[1] = "<p>{{doctor.signature}}</p>";
    assert.deepEqual(normalizeConfig(JSON.parse(JSON.stringify(c))), c);
  });
});

const section = (c: ReturnType<typeof defaultConfig>, id: string) => c.body.sections.find((s) => s.id === id)!;

/** A section's parts as v4 stored them: the whole look of every part. */
function v4() {
  const c = structuredClone(defaultConfig()) as unknown as Record<string, any>;
  c.version = 4;
  delete c.body.style;
  for (const s of c.body.sections) {
    for (const [k, p] of Object.entries<any>(s.style.parts)) {
      s.style.parts[k] = {
        font: "", size: null, sizeUnit: "pt", bold: k === "title" && s.builtin !== "signature", italic: false, underline: false,
        uppercase: false, color: "", align: "left", show: true, width: null, ...p.style,
      };
    }
    s.style.titleRule = false;
  }
  return c;
}

describe("section styles (v5)", () => {
  it("keeps only what a v4 part changed", () => {
    const old = v4();
    const cc = old.body.sections.find((s: any) => s.id === "b-chiefComplaint");
    cc.style.parts.note.italic = true;
    cc.style.parts.note.color = "#555555";
    const c = normalizeConfig(old);
    assert.deepEqual(section(c, "b-chiefComplaint").style.parts.note.style, { italic: true, color: "#555555" });
    assert.deepEqual(section(c, "b-chiefComplaint").style.parts.title.style, {});
    assert.deepEqual(section(c, "b-rx").style.parts.title.style, { font: "Georgia, serif", size: 18 });
  });

  it("prints a v4 profile the same", () => {
    const c = normalizeConfig(v4());
    const now = defaultConfig();
    for (const s of now.body.sections) assert.deepEqual(resolveParts(c, section(c, s.id)), resolveParts(now, s), s.id);
  });

  it("turns v4's line under the title into a bottom border", () => {
    const old = v4();
    old.body.sections.find((s: any) => s.id === "b-diagnosis").style.titleRule = true;
    const t = section(normalizeConfig(old), "b-diagnosis").style.parts.title.style;
    assert.deepEqual(t.border, TITLE_RULE.border);
  });

  it("applies the style for all sections unless a section changes it", () => {
    const c = defaultConfig();
    c.body.style.title = { color: "#0b5f4b", uppercase: true };
    c.body.style.note = { border: { top: false, right: false, bottom: true, left: false, line: "dotted", width: 1, color: "" } };
    section(c, "b-advice").style.parts.title.style = { color: "#aa0000" };
    const cc = resolveParts(c, section(c, "b-chiefComplaint"));
    assert.equal(cc.title.color, "#0b5f4b");
    assert.equal(cc.title.uppercase, true);
    assert.equal(cc.title.bold, true);
    assert.equal(cc.note.border?.line, "dotted");
    assert.equal(resolveParts(c, section(c, "b-advice")).title.color, "#aa0000");
    // ℞ keeps its own symbol font and size; the signature label is not a heading.
    const rx = resolveParts(c, section(c, "b-rx"));
    assert.equal(rx.title.size, 18);
    assert.equal(rx.title.color, "#0b5f4b");
    assert.equal(resolveParts(c, section(c, "b-signature")).title.uppercase, false);
  });

  it("puts ℞ instructions on one row, 40 / 20 / 40", () => {
    const rx = section(normalizeConfig(v4()), "b-rx").style;
    assert.deepEqual(rx.sigOrder, ["dose", "duration", "remarks"]);
    assert.deepEqual(
      rx.sigOrder.map((k) => rx.parts[k].width),
      [
        { v: 40, u: "pct" },
        { v: 20, u: "pct" },
        { v: 40, u: "pct" },
      ],
    );
  });

  it("drops bad style values when loading", () => {
    const c = structuredClone(defaultConfig()) as unknown as Record<string, any>;
    c.body.style.title = { color: "red;}", background: "#fff", radius: 99, margin: { top: 2, u: "mm" }, junk: 1 };
    const t = normalizeConfig(c).body.style.title;
    assert.deepEqual(t, { background: "#fff", radius: { v: 20, u: "mm" }, margin: { top: 2, right: 0, bottom: 0, left: 0, u: "mm" } });
  });

  it("keeps inches, highlight and the border's unit", () => {
    const c = structuredClone(defaultConfig()) as unknown as Record<string, any>;
    c.page.fontUnit = "in";
    c.page.fontSize = 0.14;
    c.body.style.entity = {
      size: 0.15,
      sizeUnit: "in",
      highlight: "#fff59d",
      padding: { top: 0.05, right: 0, bottom: 0.05, left: 0.1, u: "in" },
      border: { bottom: true, line: "dashed", width: 0.5, wu: "pt", color: "" },
      radius: { v: 0.04, u: "in" },
    };
    const n = normalizeConfig(c);
    assert.equal(n.page.fontSize, 0.14);
    assert.equal(n.page.fontUnit, "in");
    const e = n.body.style.entity;
    assert.equal(e.size, 0.15);
    assert.equal(e.highlight, "#fff59d");
    assert.deepEqual(e.padding, { top: 0.05, right: 0, bottom: 0.05, left: 0.1, u: "in" });
    assert.deepEqual(e.border, { top: false, right: false, bottom: true, left: false, line: "dashed", width: 0.5, wu: "pt", color: "" });
    assert.deepEqual(e.radius, { v: 0.04, u: "in" });
  });
});

describe("list sections (the doctor's own)", () => {
  it("have item and note parts like the built-in lists", () => {
    assert.deepEqual(
      sectionParts({ kind: "list" }).map((p) => p.key),
      ["section", "title", "list", "entity", "note"],
    );
  });

  it("survive saving and loading with their id, title, column and style", () => {
    const c = defaultConfig();
    const s = customSection("list", 1);
    s.title = "Diet chart";
    s.style.marker = "dash";
    c.body.sections.push(s);
    const back = normalizeConfig(JSON.parse(JSON.stringify(c))).body.sections.find((x) => x.id === s.id);
    assert.ok(back);
    assert.equal(back.kind, "list");
    assert.equal(back.title, "Diet chart");
    assert.equal(back.column, 1);
    assert.equal(back.style.marker, "dash");
    assert.ok(back.style.parts.note);
  });
});

describe("patient barcode", () => {
  it("is off in profiles saved before it, and keeps its settings when saved", () => {
    const c = defaultConfig();
    const old = JSON.parse(JSON.stringify(c));
    delete old.patient.barcode;
    assert.equal(normalizeConfig(old).patient.barcode.show, false);
    Object.assign(c.patient.barcode, { show: true, place: "left", width: { v: 1.5, u: "in" }, margin: { top: 1, right: 0, bottom: 2, left: 0, u: "mm" } });
    assert.deepEqual(normalizeConfig(JSON.parse(JSON.stringify(c))).patient.barcode, c.patient.barcode);
  });
});

describe("units", () => {
  it("converts inches without changing the size on paper", () => {
    assert.equal(convertLen(25.4, "mm", "in", 100), 1);
    assert.equal(convertLen(0.5, "in", "mm", 100), 12.7);
    assert.equal(convertLen(1, "in", "px", 100), 96);
    assert.equal(convertFont(9, "pt", "in"), 0.125);
    assert.equal(convertFont(12, "pt", "px"), 16);
    assert.equal(convertFont(0.125, "in", "pt"), 9);
  });
});
