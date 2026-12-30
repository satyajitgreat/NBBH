import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { inspectFile, previousReviews, verifySnapshot, verifyReportDigest } from "../scripts/review-coverage.mjs";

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
  const png = Buffer.from([137,80,78,71,13,10,26,10]);
  const capture = file("apps/api/walkthrough/CIAAW-1.png", png);
  assert.equal(capture.check, "binary digest");
  assert.equal(capture.bytes, png.length);
  assert.equal(capture.hash, createHash("sha256").update(png).digest("hex"));
  assert.equal(file("x.txt", "ab").match, "new");
});

test("review identifies malformed text, duplicate JSON keys, merge residue and short CSV rows", () => {
  assert.throws(() => file("x.txt", [0xc3,0x28]), /utf-8/i);
  assert.throws(() => file("x.md", "heading\n<<<<<<< main\n"), /line 2/);
  assert.throws(() => file("x.md", "heading\n\u202e"), /line 2/);
  assert.throws(() => file("x.json", '{"k":1,"\\u006b":2}'), /Duplicate/);
  assert.throws(() => file("x.csv", "id,name\n123\n"), /Invalid Record Length/);
  assert.throws(() => file("x.csv", "id,  \n123,abc\n"), /header/);
  assert.throws(() => file("x.csv", "id, id \n123,456\n"), /header/);
});

test("review follows emitted JavaScript to source without accepting a missing relative module", () => {
  const statement = 'import { x } from "../dist/apps/api/data.js";';
  assert.throws(() => file("tests/x.mjs", statement), /Missing static import/);
  assert.equal(file("tests/x.mjs", statement, null, ["apps/api/data.ts"]).check, "syntax+imports");
  assert.throws(() => file("x.ts", "const foo = ;"), /line 1/);
  assert.throws(() => file("x.ts", 'void import("./missing.js");'), /Missing static import/);
  assert.equal(file("x.ts", 'void import("./page.js");', null, ["page.tsx"]).check, "syntax+imports");
});

test("a review snapshot detects stale content, wrong ranges, duplicate, new and removed files", () => {
  const a = file("x.ts", "const n = 1;\r\n");
  const b = file("cover.webp", [1, 0, 2, 3]);
  const header = "path\tscope\tcategory\tbase_lines\ttext_lines\tbinary_bytes\tchecks\tsha256\n";
  const row = "x.ts\tqueue\tShared code\t1\t1\t\tsyntax+imports\t" + a.hash + "\n";
  const cover = "cover.webp\tqueue\tBinary asset\t\t\t4\tbinary digest\t" + b.hash + "\n";
  const snapshot = header + row + cover;
  const verify = (input, files = [a, b]) => verifySnapshot(input, files, 2);
  verify(snapshot, [file("x.ts", "const n = 1;\n"), b]);
  assert.throws(() => verify(snapshot, [file("x.ts", "const n = 2;\n"), b]), /Mismatch/);
  assert.throws(() => verify(snapshot.replace("\t1\t1", "\t1\t2")), /Mismatch/);
  assert.throws(() => verify(snapshot.replace("\t4\t", "\t3\t")), /Mismatch/);
  assert.throws(() => verify(snapshot + row), /duplicate/);
  assert.throws(() => verify(snapshot, [a]), /unknown/);
  assert.throws(() => verify(snapshot, [a, b, file("extra.ts", "")]), /Missing/);
  assert.throws(() => verify(snapshot.replace("queue", "related")), /count/);
  assert.throws(() => verify("wrong" + snapshot), /header/);
});

test("the original review queue keeps its membership, baseline and categories", () => {
  const a = file("a.ts", "const a = 1;");
  const b = file("b.ts", "const b = 2;");
  const header = "path\tscope\tcategory\tbase_lines\ttext_lines\tbinary_bytes\tchecks\tsha256\n";
  const row = (entry, role) =>
    [entry.file, role, "Tests", 4, 1, "", entry.check, entry.hash].join("\t") + "\n";
  const original = header + row(a, "queue") + row(b, "related");
  const baseline = createHash("sha256").update(JSON.stringify([["a.ts", "Tests", "4"]])).digest("hex");
  const verify = input => verifySnapshot(input, [a, b], 1, baseline);
  verify(original);
  verify(header + row(b, "related") + row(a, "queue"));
  assert.throws(() => verify(header + row(a, "related") + row(b, "queue")), /baseline/i);
  assert.throws(() => verify(original.replace("Tests", "Other")), /baseline/i);
  assert.throws(() => verify(original.replace("\t4\t", "\t5\t")), /baseline/i);
});

test("supplementary check labels and related rows are covered by the published digest", () => {
  const raw = "file.ts\trelated\tsyntax+imports\n";
  const hash = createHash("sha256").update(raw).digest("hex");
  const line = "Current inventory SHA-256 `" + hash + "`.\r\n";
  verifyReportDigest(raw.replaceAll("\n", "\r\n"), line);
  assert.throws(() => verifyReportDigest(raw.replace("imports", "imports;lint"), line), /digest/);
  assert.throws(() => verifyReportDigest(raw, ""), /digest/);
  assert.throws(() => verifyReportDigest(raw, line + line), /digest/);
});
