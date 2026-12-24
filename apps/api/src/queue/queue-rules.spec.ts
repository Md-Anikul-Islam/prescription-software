import { strict as assert } from "node:assert";
import { test } from "node:test";
import { DEFAULT_SETUP, DEFAULT_THEME, feeFor, pauseActive, MAX_SLIDES, movedOrder, normalizeSetup, publicName } from "./queue-rules";

test("movedOrder puts a patient before or after another", () => {
  const ids = ["a", "b", "c", "d"];
  assert.deepEqual(movedOrder(ids, "d", { beforeId: "b" }), ["a", "d", "b", "c"]);
  assert.deepEqual(movedOrder(ids, "a", { afterId: "c" }), ["b", "c", "a", "d"]);
  assert.deepEqual(movedOrder(ids, "a", { beforeId: "c" }), ["b", "a", "c", "d"]);
});

test("movedOrder keeps the order without a neighbour, and refuses one that has left", () => {
  assert.deepEqual(movedOrder(["a", "b"], "b", {}), ["a", "b"]);
  assert.deepEqual(movedOrder(["a", "b"], "b", { beforeId: "b" }), ["a", "b"]);
  assert.equal(movedOrder(["a", "b"], "b", { beforeId: "gone" }), null);
});

test("publicName hides as much as asked", () => {
  assert.equal(publicName("Md. Karim  Uddin", "full"), "Md. Karim Uddin");
  assert.equal(publicName("Md. Karim Uddin", "short"), "Md. Karim U.");
  assert.equal(publicName("Rahima", "short"), "Rahima");
  assert.equal(publicName("রহিমা বেগম", "short"), "রহিমা বে.");
  assert.equal(publicName("Rahima Begum", "none"), "");
  assert.equal(publicName(null, "full"), "");
});

test("normalizeSetup fills defaults and drops what is unsafe", () => {
  assert.deepEqual(normalizeSetup(null), DEFAULT_SETUP);
  const s = normalizeSetup({
    lang: "fr",
    slideSeconds: 1,
    evil: 1,
    voice: { repeat: 9, textEn: "  " },
    slides: [
      { id: "x", title: "T", image: "data:image/png;base64,AAAA" },
      { image: "https://example.com/track.png" },
      { image: "data:image/svg+xml;base64,AAAA" },
    ],
  });
  assert.equal(s.lang, "both");
  assert.equal(s.slideSeconds, 3);
  assert.equal(s.voice.repeat, 3);
  assert.equal(s.voice.textEn, DEFAULT_SETUP.voice.textEn);
  assert.equal("evil" in s, false);
  assert.deepEqual(s.slides.map((x) => x.image), ["data:image/png;base64,AAAA", "", ""]);
  assert.equal(normalizeSetup({ slides: Array(40).fill({}) }).slides.length, MAX_SLIDES);
});

test("feeFor charges each visit type its own fee", () => {
  const chamber = { feeBdt: 800, feeFollowupBdt: 500, feeReportBdt: 300 };
  assert.equal(feeFor(chamber, "new"), 800);
  assert.equal(feeFor(chamber, "followup"), 500);
  assert.equal(feeFor(chamber, "report"), 300);
});

test("feeFor falls back to the new-patient fee, keeps a free follow-up free, and has none without a fee", () => {
  assert.equal(feeFor({ feeBdt: 800, feeFollowupBdt: 500 }, undefined), 800);
  assert.equal(feeFor({ feeBdt: 800, feeFollowupBdt: null, feeReportBdt: null }, "report"), 800);
  assert.equal(feeFor({ feeBdt: 800, feeFollowupBdt: 0 }, "followup"), 0);
  assert.equal(feeFor({ feeBdt: null }, "new"), undefined);
});

test("screen layout: doctor card by default, slides kept for setups saved with slides", () => {
  assert.equal(normalizeSetup({}).layout, "doctor-left");
  assert.equal(normalizeSetup({ slides: [{ title: "Tip" }] }).layout, "slides");
  assert.equal(normalizeSetup({ layout: "queue", slides: [{ title: "Tip" }] }).layout, "queue");
  assert.equal(normalizeSetup({ layout: "sideways" }).layout, "doctor-left");
});

test("screen colours, brand and pictures are checked", () => {
  assert.deepEqual(normalizeSetup({ theme: { panel: "#0B3A5B", accent: "red", bg: "#fff" } }).theme, { ...DEFAULT_THEME, panel: "#0b3a5b" });
  assert.equal(normalizeSetup({}).brand, "Clinical OS");
  assert.equal(normalizeSetup({ brand: "" }).brand, "");
  assert.equal(normalizeSetup({ sponsor: { logo: "javascript:alert(1)" } }).sponsor.logo, "");
  assert.equal(normalizeSetup({ doctor: { photo: "https://example.com/me.jpg" } }).doctor.photo, "https://example.com/me.jpg");
  assert.equal(normalizeSetup({ sponsor: { logo: "https://example.com/x.png" } }).sponsor.logo, "");
});

test("a pause holds until its time, or until resumed", () => {
  const now = new Date("2026-12-24T10:00:00Z");
  assert.equal(pauseActive(null, now), false);
  assert.equal(pauseActive({ until: null }, now), true);
  assert.equal(pauseActive({ until: new Date("2026-12-24T10:05:00Z") }, now), true);
  assert.equal(pauseActive({ until: new Date("2026-12-24T09:55:00Z") }, now), false);
});
