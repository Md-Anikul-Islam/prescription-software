import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { builtInConfig, defaultConfig, normalizeConfig } from "./defaults.ts";

const signature = (c: ReturnType<typeof defaultConfig>) => c.body.sections.find((s) => s.kind === "builtin" && s.builtin === "signature");

/** A profile as v3 stored it: signature field in the footer, no signature section. */
function v3(cell = '<p style="text-align: right">{{doctor.signature}}</p><p style="text-align: right">{{doctor.name}}</p>') {
  const c = structuredClone(defaultConfig()) as unknown as Record<string, any>;
  c.version = 3;
  c.body.sections = c.body.sections.filter((s: { builtin?: string }) => s.builtin !== "signature");
  c.footer.cells[1] = cell;
  return c;
}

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
    assert.equal(c.version, 4);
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

  it("leaves a v4 profile as saved", () => {
    const c = defaultConfig();
    signature(c)!.show = false;
    c.footer.cells[1] = "<p>{{doctor.signature}}</p>";
    assert.deepEqual(normalizeConfig(JSON.parse(JSON.stringify(c))), c);
  });
});
