import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buffer } from "node:stream/consumers";
import assert from "node:assert/strict";
import PDFDocument from "pdfkit";
import {
  migrationPlan,
  verifyMigrationBundle,
} from "../database/migrations.mjs";
import { verifyLock } from "./check-locks.mjs";
import { readEvidence, reviewJson } from "./review-json.mjs";

function validateBundle(archive) {
  const read = (file) => reviewJson(readEvidence(file));
  verifyLock(read("package.json"), read("package-lock.json"));
  verifyMigrationBundle(migrationPlan([]));
  const members = ["package.json", "package-lock.json"];
  function walk(path) {
    members.push(path + "/");
    for (const item of readdirSync(path, { withFileTypes: true })) {
      assert.match(item.name, /^[a-zA-Z0-9_][a-zA-Z0-9._-]*$/);
      const name = path + "/" + item.name;
      if (item.isDirectory()) walk(name);
      else {
        assert.ok(item.isFile(), "Unexpected link in server stage");
        members.push(name);
      }
    }
  }
  for (const folder of ["dist", "database", "packages/print/fonts", "apps/api/walkthrough"])
    walk(folder);
  for (const file of [
    "dist/apps/api/main.js",
    "dist/apps/api/studyWalkthrough.js",
    "dist/packages/contracts/studySources.js",
    "dist/apps/worker/main.js",
    "dist/packages/familyEvidence.js",
    "dist/packages/shiftEvidence.js",
    "dist/database/target.mjs",
    "dist/database/shop-hosts.mjs",
    "database/run.mjs",
    "database/shop-hosts.mjs",
    "database/target.mjs",
    "database/migrations.mjs",
  ])
    assert.ok(members.includes(file), "Incomplete server stage: " + file);
  // This script runs inside the clean Linux packaging stage. Only compare
  // against known regular files, never unpack the archive into that stage.
  const run = (flag) =>
    execFileSync("tar", [flag, archive], { encoding: "utf8", timeout: 30000 });
  const listing = run("-tzf").trimEnd().split("\n");
  assert.deepEqual(
    listing.sort(),
    members.sort(),
    "Archive inventory differs from clean stage",
  );
  const types = run("-tvzf").trimEnd().split("\n");
  assert.ok(
    types.length === members.length &&
      types.every((line) => /^[-d]/.test(line)),
    "Unexpected archive entry type",
  );
  run("-dzf");
}
validateBundle(resolve(process.argv[2]));
// Run the compiled handler against the clean, byte-compared release tree.
// A source checkout or an unrelated PNG must never fill a missing frame.
const { studyWalkthrough } = await import(
  pathToFileURL(resolve("dist/apps/api/studyWalkthrough.js")).href
);
const { screens } = await studyWalkthrough();
assert.equal(screens.length, 12);
assert.equal(readdirSync("apps/api/walkthrough").length, screens.length);
console.log("PASS packaged administrator walkthrough with 12 verified captures");
const original = process.cwd();
const dir = mkdtempSync(resolve(".archive-check-"));
try {
  // Only materialize the known files after comparing their exact bytes with
  // this build. Never load code or dependencies supplied solely by a tarball.
  for (const file of [
    "package.json",
    "dist/apps/api/printSale.js",
    "packages/print/fonts/NotoSansBengali-Regular.ttf",
    "packages/print/fonts/NotoSansDevanagari-Regular.ttf",
  ]) {
    const local = readFileSync(file);
    const bytes = execFileSync(
      "tar",
      ["-xOzf", resolve(process.argv[2]), file],
      {
        maxBuffer: local.length + 65536,
        timeout: 30000,
      },
    );
    assert.ok(local.equals(bytes), "Packaged file differs from build: " + file);
    const target = resolve(dir, file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes, { flag: "wx" });
  }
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
