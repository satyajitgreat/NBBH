import { mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buffer } from "node:stream/consumers";
import assert from "node:assert/strict";
import PDFDocument from "pdfkit";
const original = process.cwd();
const dir = mkdtempSync(resolve(".archive-check-"));
try {
  execFileSync("tar", ["-xzf", resolve(process.argv[2]), "-C", dir]);
  process.chdir(dir);
  const { line } = await import(
    pathToFileURL(resolve("dist/apps/api/printSale.js")).href
  );
  for (const text of ["रसीद", "রসিদ", "Invoice 42 रसीद রসিদ"]) {
    const doc = new PDFDocument();
    const pdf = buffer(doc);
    line(doc, text);
    doc.end();
    const bytes = await pdf;
    assert.ok(bytes.includes(Buffer.from("/FontFile2")));
    if (text.startsWith("Invoice"))
      assert.equal(bytes.toString("latin1").match(/\/FontFile2\b/g)?.length, 2);
  }
  console.log(
    "PASS standalone receipt archive with embedded Hindi and Bengali fonts",
  );
} finally {
  process.chdir(original);
  rmSync(dir, { recursive: true, force: true });
}
