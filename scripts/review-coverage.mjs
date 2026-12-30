// Compare a checkout with the two V9.38 review logs. A matching digest can
// establish unchanged contents. A successful parse is never a manual review.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { dirname, posix, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parse } from "csv-parse/sync";
import ts from "typescript";
import { reviewJson } from "./review-json.mjs";

const sha = data => createHash("sha256").update(data).digest("hex");
const text = raw => new TextDecoder("utf-8", {fatal:true, ignoreBOM:true}).decode(raw);
const logs = ["docs/audit-v938-coverage.md", "docs/audit-v938-artifacts.md"];

export function previousReviews(sourceLog, artifactLog) {
  const prior = new Map();
  for (const [,path,lines,digest] of sourceLog.matchAll(
    /^\| ([^\s|]+) \| 1-(\d+) \| ([a-f0-9]{16}) \|/gm,
  )) {
    // Later checkpoints supersede the prior review for this path.
    prior.set(path, {kind:"source", lines:Number(lines), digest});
  }
  for (const [,path,digest] of artifactLog.matchAll(
    /^\| ([^|]+) \| [^|]+ \| [^|]+ \| ([a-f0-9]{64}) \|/gm,
  )) {
    if (prior.has(path)) throw Error("Overlapping inventory entry " + path);
    prior.set(path, {kind:"artifact", digest});
  }
  return prior;
}

function checkModule(file, source, paths) {
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, false);
  const diagnostic = parsed.parseDiagnostics[0];
  if (diagnostic) {
    const pos = parsed.getLineAndCharacterOfPosition(diagnostic.start);
    throw Error("line " + (pos.line+1) + " " + ts.flattenDiagnosticMessageText(diagnostic.messageText, " "));
  }
  const references = new Set();
  function inspect(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const name = node.moduleSpecifier?.text;
      if (name?.startsWith(".")) references.add(name);
    }
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const name = node.arguments[0];
      if (name && ts.isStringLiteralLike(name) && name.text.startsWith(".")) references.add(name.text);
    }
    ts.forEachChild(node, inspect);
  }
  inspect(parsed);
  for (const name of references) {
    const target = posix.normalize(posix.join(dirname(file).replaceAll("\\","/"),name));
    // TypeScript emits the API and shared code into dist with the same
    // relative names. Next emits a routes declaration during each web build.
    if (/^apps\/(admin|customer)\/next-env\.d\.ts$/.test(file) &&
        ["./.next/types/routes.d.ts", "./.next/types/root-params.d.ts"].includes(name)) continue;
    const base = target.replace(/^dist\/(?=(?:apps|database|packages)\/)/, "").replace(/\.js$/, "");
    const candidates = [target, ...[".ts", ".tsx", ".js", ".mjs"].flatMap(ext =>
      [base+ext, base+"/index"+ext])];
    if (!candidates.some(p => paths.has(p))) throw Error("Missing static import " + name);
  }
  return "syntax+imports";
}

export function inspectFile(file, raw, prior, paths) {
  const binary = /\.(?:png|ttf|webp|xlsx)$/i.test(file);
  const source = binary ? null : text(raw).replaceAll("\r\n", "\n");
  const hash = sha(source ?? raw);
  let match = "new";
  if (prior) {
    const same = prior.kind === "source"
      ? hash.startsWith(prior.digest) && source?.trimEnd().split("\n").length === prior.lines
      : prior.digest === hash || prior.digest === sha(raw);
    match = prior.kind + (same ? "-match" : "-changed");
  }
  if (binary) return {file, match, hash, check:"binary digest", bytes:raw.length};
  const lines = source ? source.split("\n") : [];
  if (lines.at(-1) === "") lines.pop();
  for (const [index, line] of lines.entries()) {
    if (/^(?:<<<<<<< |=======\s*$|>>>>>>> )/.test(line))
      throw Error("Unresolved merge at line " + (index+1));
    if (/[\x00-\x08\x0b\x0d-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(line))
      throw Error("Unexpected control character at line " + (index+1));
  }
  let check = "text";
  if (/\.(?:tsx?|m?js)$/.test(file)) check = checkModule(file, source, paths);
  if (file.endsWith(".json") || file === "packages/contracts/openapi.yaml") {
    reviewJson(source, (_, value) => value);
    check = "json+unique-keys";
  }
  if (file.endsWith(".csv")) {
    const rows = parse(source, {bom:true});
    const labels = rows[0]?.map(name => name.trim());
    if (!labels?.length || labels.includes("") || new Set(labels).size !== labels.length)
      throw Error("Missing or duplicate CSV header");
    check = "csv+width";
  }
  return {file, match, hash, check, lines:lines.length};
}

// The queue excludes unchanged files from the original source review. Track
// related fixes separately so they cannot replace an item in the queue.
// Sorted [path, category, base_lines] tuples from the original eb2be21 review.
const queueBaseline = "18106b37c99a3f8ed2c7420bf97bf03294af66ef272ebfb533c339ed915c8082";
export function verifySnapshot(raw, files, expected, baseline) {
  const [header, ...rows] = parse(raw, {delimiter:"\t", bom:true});
  if (header?.join("\t") !== "path\tscope\tcategory\tbase_lines\ttext_lines\tbinary_bytes\tchecks\tsha256")
    throw Error("Invalid review snapshot header");
  const remaining = new Map(files.map(f => [f.file, f]));
  const queue = [];
  for (const [path, scope, category, base, lines, bytes, checks, hash] of rows) {
    const current = remaining.get(path);
    if (!current) throw Error("Review snapshot contains duplicate or unknown path " + path);
    remaining.delete(path);
    if (!["queue", "related"].includes(scope) || !category.trim() ||
        (current.lines === undefined ? base !== "" : !/^\d+$/.test(base)) ||
        lines !== String(current.lines ?? "") || bytes !== String(current.bytes ?? "") ||
        hash !== current.hash || checks.split(";")[0] !== current.check)
      throw Error("Mismatch in review snapshot for " + path);
    if (scope === "queue") queue.push([path, category, base]);
  }
  if (remaining.size) throw Error("Missing review snapshot entry for " + remaining.keys().next().value);
  if (queue.length !== expected) throw Error("Wrong review queue count " + queue.length);
  queue.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  if (baseline && sha(JSON.stringify(queue)) !== baseline)
    throw Error("The review queue differs from its historical baseline");
}

export function verifyReportDigest(raw, report) {
  const pins = [...report.matchAll(/^Current inventory SHA-256 `([0-9a-f]{64})`\.?\r?$/gm)];
  if (pins.length !== 1 || pins[0][1] !== sha(raw.replaceAll("\r\n", "\n")))
    throw Error("Review inventory digest does not match the report");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const paths = new Set(execFileSync("git", ["ls-files", "-z"], {encoding:"utf8"}).split("\0").filter(Boolean));
  const prior = previousReviews(...logs.map(f => text(readFileSync(f))));
  const sourceCount = [...prior.values()].filter(p => p.kind === "source").length;
  if (sourceCount !== 667 || prior.size !== 991) throw Error("Incomplete review inventory");
  const files = [], errors = [];
  for (const file of paths) {
    try {
      if (!lstatSync(file).isFile()) throw Error("Not a regular file");
      files.push(inspectFile(file, readFileSync(file), prior.get(file), paths));
    } catch (error) {
      errors.push([file, error.message]);
    }
  }
  const removed = [...prior.keys()].filter(file => !paths.has(file));
  if (process.argv.includes("--verify-748")) {
    const inventory = "evidence/v9.38-748-review.tsv";
    const report = "docs/quality/V9.38-748-REVIEW.md";
    const scope = files.filter(f => f.match !== "source-match" &&
      f.file !== inventory && f.file !== report);
    const raw = text(readFileSync(inventory));
    verifySnapshot(raw, scope, 748, queueBaseline);
    verifyReportDigest(raw, text(readFileSync(report)));
    if (removed.length) throw Error("Historical review path removed: " + removed[0]);
  }
  const count = key => Object.fromEntries(Object.entries(Object.groupBy(files, f => f[key]))
    .map(([k, items]) => [k, items.length]));
  const summary = {
    tracked: paths.size, checked:files.length, lines:files.reduce((n,f)=>n+(f.lines??0),0),
    comparison:count("match"), methods:count("check"), removed, errors,
  };
  console.log(JSON.stringify(process.argv.includes("--details") ? {summary,files} : summary, null, 2));
  if (errors.length) process.exitCode = 1;
}
