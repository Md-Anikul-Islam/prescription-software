import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptFile, cleanFileName, sniff } from "./attachment-file";

const pad = (head: number[] | string) => Buffer.concat([Buffer.from(head as string), Buffer.alloc(32)]);

test("images and PDFs are known by their bytes, whatever they are called", () => {
  assert.equal(sniff(pad("%PDF-1.7")), "application/pdf");
  assert.equal(sniff(pad([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(sniff(pad("RIFF0000WEBP")), "image/webp");
  assert.deepEqual(acceptFile("report.exe", pad("%PDF-1.4")), { mime: "application/pdf", ext: "pdf" });
});

test("office and scan files are kept for download only", () => {
  assert.deepEqual(acceptFile("Report.DOCX", pad("PK")), { mime: "application/octet-stream", ext: "docx" });
});

test("web pages, scripts and programs are refused, also when named like an image", () => {
  for (const n of ["x.html", "x.svg", "x.js", "x.exe", "noext"]) assert.equal(acceptFile(n, pad("<html><script>")), null);
  assert.equal(acceptFile("photo.png", pad("<html><script>")), null);
});

test("a file name loses its folders and header characters and keeps Bangla", () => {
  assert.equal(cleanFileName('../../etc/a"b.pdf'), "ab.pdf");
  assert.equal(cleanFileName(Buffer.from("রিপোর্ট.pdf", "utf8").toString("latin1")), "রিপোর্ট.pdf");
  assert.equal(cleanFileName(""), "file");
});
