import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..", "templates");
const html = fs.readFileSync(path.join(root, "print/shared/general.body.html"), "utf8");
const css = fs.readFileSync(path.join(root, "print/shared/pad.css"), "utf8");
const render = fs.readFileSync(path.join(root, "print/shared/render.js"), "utf8");
const sample = JSON.parse(fs.readFileSync(path.join(root, "samples/sample-prescription.json"), "utf8"));
const en = JSON.parse(fs.readFileSync(path.join(root, "locales/en.json"), "utf8"));
const bn = JSON.parse(fs.readFileSync(path.join(root, "locales/bn.json"), "utf8"));

const needHtml = [
  'class="sheet a5 bd-pad"',
  "patient-strip",
  "clinical-sidebar",
  "data-meds-list",
  "data-investigations",
  "data-collapse-empty",
  "data-date=\"rx.authoredOn\"",
  "data-pad-header",
  "data-pad-strip",
  "data-pad-left",
  "data-pad-right-blocks",
  "data-pad-footer",
  'data-slot-bind="prescriber.name"',
];
const needCss = [
  ".sheet.bd-pad",
  ".patient-strip",
  ".clinical-sidebar",
  ".meds-list",
  ".pad-body",
  "--pad-left-ratio",
  ".patient-strip-field.is-layout-hidden",
];
const needRender = [
  "data-meds-list",
  "data-investigations",
  "data-collapse-empty",
  "formatDateOnly",
  "medListItems",
  "applyPadLayout",
  "defaultPadLayout",
  "fillZoneSlots",
];
const needLabels = ["history", "on_examination", "investigation"];

const missing = [];
for (const s of needHtml) if (!html.includes(s)) missing.push(`html:${s}`);
for (const s of needCss) if (!css.includes(s)) missing.push(`css:${s}`);
for (const s of needRender) if (!render.includes(s)) missing.push(`render:${s}`);
for (const s of needLabels) {
  if (!en.labels[s]) missing.push(`en:${s}`);
  if (!bn.labels[s]) missing.push(`bn:${s}`);
}
if (!sample.rx.clinicalHistory) missing.push("sample:clinicalHistory");
if (!Array.isArray(sample.rx.investigations)) missing.push("sample:investigations");

if (missing.length) {
  console.error("BD pad smoke failed:\n" + missing.join("\n"));
  process.exit(1);
}
console.log("BD pad smoke OK — L-layout markup/CSS/renderer/locales/sample present");
