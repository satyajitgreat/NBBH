import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { inspectFile, previousReviews } from "../scripts/review-coverage.mjs";

const file = (path, data, prior, others = []) =>
  inspectFile(path, Buffer.from(data), prior, new Set([path, ...others]));

test("checkpoints use the latest source hash with LF normalization and verify its range", () => {
  const hash = createHash("sha256").update("a\nb\n").digest("hex").slice(0,16);
  const first = "| a.txt | 1-1 | 0123456789abcdef |";
  const prior = previousReviews(first + "\n| a.txt | 1-2 | " + hash + " |", "").get("a.txt");
  assert.equal(file("a.txt", "a\r\nb\r\n", prior).match, "source-match");
  assert.equal(file("a.txt", "a\nc\n", prior).match, "source-changed");
  assert.equal(file("a.txt", "a\nb\n", {...prior, lines:1}).match, "source-changed");
  assert.equal(file("x.webp", [0,255,0]).check, "binary digest");
  assert.equal(file("x.txt", "ab").match, "new");
});

test("review identifies malformed text, duplicate JSON keys, merge residue and short CSV rows", () => {
  assert.throws(() => file("x.txt", [0xc3,0x28]), /utf-8/i);
  assert.throws(() => file("x.md", "heading\n<<<<<<< main\n"), /line 2/);
  assert.throws(() => file("x.md", "heading\n\u202e"), /line 2/);
  assert.throws(() => file("x.json", '{"k":1,"\\u006b":2}'), /Duplicate/);
  assert.throws(() => file("x.csv", "id,name\n123\n"), /Invalid Record Length/);
});

test("review follows emitted JavaScript to source without accepting a missing relative module", () => {
  const statement = 'import { x } from "../dist/apps/api/data.js";';
  assert.throws(() => file("tests/x.mjs", statement), /Missing static import/);
  assert.equal(file("tests/x.mjs", statement, null, ["apps/api/data.ts"]).check, "syntax+imports");
  assert.throws(() => file("x.ts", "const foo = ;"), /line 1/);
});
