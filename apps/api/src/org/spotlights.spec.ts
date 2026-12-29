import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { clearSponsorImage, publicSponsorImagePath, readSponsorImageBytes, saveSponsorImageOriginal } from "./sponsor-image.store";
import { asSpotlight, asSpotlights, pickSpotlight, spotlightConflict, spotlightLink, type LegacySponsor } from "./spotlights";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const spot = (id: string, doctorIds: string[], enabled = true) =>
  asSpotlight({ id, enabled, targetMode: doctorIds.length ? "selected" : "all", doctorIds });
const anyImage = () => true;

const legacy: LegacySponsor = {
  sponsorEnabled: true,
  sponsorEyebrow: "Partner product",
  sponsorTitle: "Seclo",
  sponsorCaption: "",
  sponsorImageUrl: "",
  sponsorLinkUrl: "",
  sponsorTargetMode: "selected",
  sponsorDoctorIds: [A],
};

test("only assigned doctors get a spotlight", () => {
  const list = [spot("all", []), spot("a", [A]), spot("b", [B])];
  assert.equal(pickSpotlight(list, A, anyImage)?.id, "a");
  assert.equal(pickSpotlight(list, B, anyImage)?.id, "b");
  assert.equal(pickSpotlight(list, C, anyImage), null);
  assert.equal(pickSpotlight(list, null, anyImage), null);
});

test("switched off or imageless spotlights never show", () => {
  assert.equal(pickSpotlight([spot("a", [A], false)], A, anyImage), null);
  assert.equal(pickSpotlight([spot("a", [A])], A, () => false), null);
});

test("only one live spotlight per doctor", () => {
  const list = [spot("a", [A]), spot("off", [B], false)];
  assert.equal(spotlightConflict(list, spot("x", [C, A]))?.doctorId, A);
  assert.equal(spotlightConflict(list, spot("x", [B])), null);
  assert.equal(spotlightConflict(list, spot("x", [A], false)), null);
  assert.equal(spotlightConflict(list, spot("a", [A, B])), null);
});

test("an earlier spotlight for all doctors is kept, off and unassigned", () => {
  const [one] = asSpotlights([{ id: "x", enabled: true, title: "T", targetMode: "all", doctorIds: [A] }], legacy, () => false);
  assert.deepEqual([one.enabled, one.targetMode, one.title, one.doctorIds], [false, "selected", "T", []]);
  const [old] = asSpotlights(undefined, { ...legacy, sponsorTargetMode: "all" }, () => false);
  assert.deepEqual([old.enabled, old.doctorIds], [false, []]);
});

test("the old single spotlight is carried over once", () => {
  const [first] = asSpotlights(undefined, legacy, () => false);
  assert.deepEqual([first.id, first.enabled, first.title, first.doctorIds], ["legacy", true, "Seclo", [A]]);
  assert.deepEqual(asSpotlights([], legacy, () => true), []);
  assert.deepEqual(asSpotlights(undefined, { ...legacy, sponsorEnabled: false, sponsorTitle: "" }, () => false), []);
  assert.deepEqual(asSpotlights([{ id: "../x" }, { id: "ok" }, { id: "ok" }], legacy, () => false).map((s) => s.id), ["ok"]);
});

test("only web links are kept", () => {
  assert.equal(spotlightLink("javascript:alert(1)"), "");
  assert.equal(spotlightLink(" https://example.com/a "), "https://example.com/a");
});

test("spotlight images are stored and removed independently", () => {
  const dir = mkdtempSync(join(tmpdir(), "spot-"));
  process.env.SPONSOR_UPLOAD_DIR = dir;
  try {
    const file = (body: string) => ({ buffer: Buffer.from(body), mimetype: "image/png", originalname: "a.png", size: body.length });
    saveSponsorImageOriginal(file("one"));
    saveSponsorImageOriginal(file("two"), "spot_2");
    saveSponsorImageOriginal(file("same"), "spot_3");
    saveSponsorImageOriginal(file("same"));
    assert.match(publicSponsorImagePath("spot_2"), /^\/org\/sponsor-image\/spot_2\?v=/);
    assert.equal(readSponsorImageBytes("spot_2")?.buffer.toString(), "two");
    clearSponsorImage();
    assert.equal(publicSponsorImagePath(), "");
    assert.equal(readSponsorImageBytes("spot_3")?.buffer.toString(), "same");
    assert.equal(publicSponsorImagePath("../spot"), "");
    assert.throws(() => saveSponsorImageOriginal(file("x"), "../x"));
  } finally {
    delete process.env.SPONSOR_UPLOAD_DIR;
    rmSync(dir, { recursive: true, force: true });
  }
});
