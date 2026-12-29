import assert from "node:assert/strict";
import { test } from "node:test";
import zxing from "@zxing/library";
import { barcodeSvg, code128 } from "./barcode.ts";

/** Reads the drawn SVG back with the decoder the app scans with. */
function read(text: string): string {
  const svg = barcodeSvg(text);
  const width = Number(/viewBox="0 0 (\d+)/.exec(svg)![1]);
  const k = 3;
  const h = 30;
  const px = new Uint8ClampedArray(width * k * h).fill(255);
  for (const [, x, w] of svg.matchAll(/M(\d+) 0h(\d+)v10h-/g)) {
    if (Number(w) === width) continue;
    for (let y = 0; y < h; y++) px.fill(0, y * width * k + Number(x) * k, y * width * k + (Number(x) + Number(w)) * k);
  }
  const bitmap = new zxing.BinaryBitmap(new zxing.HybridBinarizer(new zxing.RGBLuminanceSource(px, width * k, h)));
  return new zxing.Code128Reader().decode(bitmap).getText();
}

test("the drawn code reads back as the same text", () => {
  for (const t of ["P000031", "P1234567", "P000000", "P2147483647", "AB 12", "Clinic-7"]) assert.equal(read(t), t);
});

test("pairs of digits keep a patient's code short", () => {
  assert.equal(code128("P000031")!.length, 8); // start, P, to code C, 3 pairs, check, stop
});

test("text a barcode cannot hold gives nothing", () => {
  assert.equal(barcodeSvg(""), "");
  assert.equal(barcodeSvg("রোগী"), "");
});
