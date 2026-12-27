import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { profileFromPadLayout } from "./pad-layout";

const chamber = { paperDefault: "a5", padAccent: "#1f4e9b" };
const slot = (bind: string, column = 0, extra = {}) => ({ id: bind, kind: "bound", bind, column, visible: true, ...extra });
const shown = (c: ReturnType<typeof profileFromPadLayout>, column: number) =>
  c.body.sections.filter((s) => s.show && s.column === column).map((s) => s.builtin);

describe("profileFromPadLayout", () => {
  it("takes paper and colour from the chamber", () => {
    const a4 = profileFromPadLayout({}, { paperDefault: "A4", padAccent: "red;}" });
    assert.equal(a4.page.paper, "A4");
    assert.equal(a4.page.accent, "#0b5f4b", "not a hex colour");
    assert.equal(profileFromPadLayout({}, chamber).page.paper, "A5");
    assert.match(profileFromPadLayout({}, chamber).header.cells[1], /#1f4e9b/);
  });

  it("keeps the order and columns of the blocks, each once", () => {
    const c = profileFromPadLayout({ body: { leftRatio: 0.4, leftBlocks: ["diagnosis", "advice", "diagnosis", "nope"], rightBlocks: ["advice", "history"] } }, chamber);
    assert.equal(c.body.split.v, 40);
    assert.deepEqual(shown(c, 0), ["diagnosis", "advice"]);
    assert.deepEqual(shown(c, 1), ["rx", "history", "chiefComplaint", "onExamination", "investigations", "followUp"]);
  });

  it("limits the left column as the classic pad did", () => {
    assert.equal(profileFromPadLayout({ body: { leftRatio: 0.9 } }, chamber).body.split.v, 45);
    assert.equal(profileFromPadLayout({ body: { leftRatio: "x" } }, chamber).body.split.v, 34);
  });

  it("leaves out hidden slots and patient fields", () => {
    const c = profileFromPadLayout(
      { header: { columns: 2, slots: [slot("prescriber.name"), slot("prescriber.phone", 0, { visible: false })] }, patientStrip: { fields: { weight: false } } },
      chamber,
    );
    assert.match(c.header.cells[0], /doctor\.name/);
    assert.doesNotMatch(c.header.cells[0], /doctor\.phone/);
    assert.deepEqual(c.patient.fields.filter((f) => !f.show).map((f) => f.key), ["weight"]);
  });

  it("prints no band when every slot is hidden", () => {
    const c = profileFromPadLayout({ footer: { columns: 2, slots: [slot("qr", 0, { visible: false })] } }, chamber);
    assert.equal(c.footer.enabled, false);
  });

  it("escapes the doctor's own lines", () => {
    const c = profileFromPadLayout({ header: { columns: 2, slots: [{ kind: "custom", column: 1, text: "A & <b>B</b>\n\nC" }] } }, chamber);
    assert.match(c.header.cells[1], /A &amp; &lt;b&gt;B&lt;\/b&gt;/);
    assert.equal(c.header.cells[1].match(/<p/g)?.length, 2, "blank lines dropped");
  });

  it("puts the QR and signature where the classic footer did", () => {
    const slots = [slot("chamber.name", 1), slot("qr"), slot("signature")];
    const three = profileFromPadLayout({ footer: { columns: 3, slots } }, chamber).footer.cells;
    assert.match(three[0], /chamber\.name/);
    assert.match(three[1], /rx\.qr/);
    assert.match(three[2], /doctor\.signature/);
    const two = profileFromPadLayout({ footer: { columns: 2, slots } }, chamber).footer.cells;
    assert.match(two[0], /rx\.qr/);
    assert.match(two[1], /doctor\.signature/);
  });
});
