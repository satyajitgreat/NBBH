import { importSummary, importSummaryQuery } from "../packages/contracts/catalogue.ts";
import { transactionPolicy } from "../apps/api/transactionPolicy.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { dirname, posix, join } from "node:path";
import test from "node:test";
import ts from "typescript";
import { savedOffer } from "../packages/contracts/schoolCopy.ts";

const read = (p) => readFileSync(p, "utf8");
const contract = JSON.parse(read("packages/contracts/openapi.yaml"));
const clean = (p) => p.replaceAll("\\", "/");
function files(root) {
  return readdirSync(root, { withFileTypes: true }).flatMap((e) => {
    const p = clean(join(root, e.name));
    if (e.isDirectory())
      return e.name.startsWith(".") ||
        [
          "node_modules",
          "dist",
          "build",
          "coverage",
          "android",
          "ios",
        ].includes(e.name)
        ? []
        : files(p);
    return /\.(?:tsx?|m?js)$/.test(e.name) && !e.name.endsWith(".d.ts")
      ? [p]
      : [];
  });
}
const paths = new Set(["apps", "packages", "database"].flatMap(files));
const graph = new Map(),
  external = new Map();
for (const path of paths) {
  const edges = new Set(),
    imports = new Set();
  for (const { fileName: spec } of ts.preProcessFile(read(path), true, true)
    .importedFiles) {
    if (!spec.startsWith(".")) {
      imports.add(spec);
      continue;
    }
    const p = posix.normalize(posix.join(clean(dirname(path)), spec));
    const key = p.replace(/\.js$/, "");
    const hit = [
      p,
      key + ".ts",
      key + ".tsx",
      key + ".js",
      key + "/index.ts",
      key + "/index.tsx",
      key + "/index.js",
    ].find((t) => paths.has(t));
    if (hit) edges.add(hit);
  }
  graph.set(path, edges);
  external.set(path, imports);
}

test("ADR 001: web, native, worker and shared modules do not depend on the HTTP entry point", () => {
  assert(
    paths.has("apps/api/main.ts") &&
      paths.has("apps/admin/pages/index.tsx") &&
      paths.has("apps/customer/pages/index.tsx"),
  );
  assert(
    graph.get("apps/admin/SchoolOffer.tsx").has("packages/api-client/browser.ts"),
  );
  const violations = [];
  for (const [from, edges] of graph)
    for (const to of edges) {
      if (
        to === "apps/api/main.ts" ||
        (from.startsWith("packages/") && to.startsWith("apps/")) ||
        (/^apps\/(customer|admin|mobile)\//.test(from) &&
          /^(apps\/(api|worker)|database)\//.test(to))
      )
        violations.push(from + " -> " + to);
    }
  assert.deepEqual(violations, []);
});
test("Shared business rules and contracts stay independent of database drivers and HTTP frameworks", () => {
  const violations = [];
  for (const [file, imports] of external) {
    if (!file.startsWith("packages/") || file.startsWith("packages/ui/"))
      continue;
    for (const spec of imports)
      if (/^(pg|express|knex|next|@nestjs)(\/|$)/.test(spec))
        violations.push(file + " -> " + spec);
    for (const edge of graph.get(file))
      if (edge.startsWith("database/")) violations.push(file + " -> " + edge);
  }
  assert.deepEqual(violations, []);
});
test("Local modules have no circular dependencies including type imports", () => {
  const seen = new Set(),
    stack = [],
    cycles = [];
  function visit(node) {
    if (stack.includes(node)) {
      cycles.push([...stack.slice(stack.indexOf(node)), node].join(" -> "));
      return;
    }
    if (seen.has(node)) return;
    seen.add(node);
    stack.push(node);
    for (const dep of graph.get(node)) visit(dep);
    stack.pop();
  }
  for (const file of paths) visit(file);
  console.log(
    "Dependency graph",
    paths.size,
    "modules",
    [...graph.values()].reduce((s, e) => s + e.size, 0),
    "local imports",
  );
  assert.deepEqual(cycles, []);
});
test("ADR 001: quotation routes are administrator-only and the school document rejects extra fields", () => {
  assert(existsSync("docs/quality/ADR-001.md"));
  const protectedOps = [
    "simulateQuotation",
    "saveSchoolQuotation",
    "schoolQuotations",
    "schoolQuotationPdf",
  ];
  const ops = Object.values(contract.paths)
    .flatMap((p) => Object.values(p))
    .filter((op) => protectedOps.includes(op.operationId));
  assert.deepEqual(ops.map((op) => op.operationId).sort(), protectedOps.sort());
  for (const op of ops) assert.equal(op.description, "ADMIN");
  const example = {
    id: "00000000-0000-4000-8000-000000000001",
    reference: "NBBH-Q-2026-0001",
    issued: "2026-12-28T02:00:00.000Z",
    offer: {
      school: "School A",
      year: null,
      sets: 1,
      lines: [{ label: "Class 5", sets: 1, pricePaise: 100000 }],
      listPaise: 100000,
      salesPaise: 100000,
      discountPaise: 0,
      eligiblePaise: 80000,
      commissionBps: 1500,
      commissionPaise: 12000,
      capPaise: null,
      basis: "books",
    },
  };
  assert.deepEqual(savedOffer.parse(example), example);
  for (const field of [
    "costPaise",
    "grossPaise",
    "marginBps",
    "netPaise",
    "targetBps",
    "breakEvenBps",
    "fixedPaise",
    "author",
  ]) {
    for (const get of [(x) => x, (x) => x.offer, (x) => x.offer.lines[0]]) {
      const modified = structuredClone(example);
      get(modified)[field] = 123;
      assert.equal(savedOffer.safeParse(modified).success, false, field);
    }
  }
});

test("ADR 008: commands never use a read snapshot before locking their key", () => {
  const paths = JSON.parse(readFileSync("packages/contracts/openapi.yaml", "utf8")).paths;
  const protectedWrites = [];
  for (const path of Object.values(paths)) {
    if (!path.post) continue;
    const name = path.post.operationId;
    const policy = transactionPolicy(name, true);
    assert.notEqual(policy, "snapshot", name);
    if (policy === "lockedSnapshot") protectedWrites.push(name);
  }
  assert.deepEqual(protectedWrites.sort(), ["freezeStatement", "verifyStatement"]);
  for (const report of ["partyStatement", "statementArchive", "familyReport", "products", "dockDesk"]) {
    assert.equal(transactionPolicy(report, false), "snapshot");
    assert.equal(transactionPolicy(report, true), "standard");
  }
});

test("ADRs 013 and 016: cash, bank and Finance reports read a single snapshot", () => {
  const paths = JSON.parse(readFileSync("packages/contracts/openapi.yaml", "utf8")).paths;
  for (const name of ["cashDesk", "bankDesk", "report", "excel"]) {
    assert.ok(Object.values(paths).some((path) => path.get?.operationId === name));
    assert.equal(transactionPolicy(name, false), "snapshot", name);
    assert.equal(transactionPolicy(name, true), "standard", name);
  }
});

test("ADR 017: the catalogue selector contract accepts only batch metadata", () => {
  const item = {
    id: "7b0d3032-660d-4905-9950-d5f2eab63818", uid: "owner", version: 1, titleCount: 5000,
  };
  assert.ok(importSummary.safeParse(item).success);
  for (const key of ["items", "original", "hash", "pricePaise", "costPaise", "barcode"]) {
    assert.equal(importSummary.safeParse({ ...item, [key]: "private" }).success, false);
  }
  const route = contract.paths["/imports"].get;
  assert.deepEqual(
    route.parameters.filter((p) => p.in === "query").map((p) => p.name).sort(),
    ["after", "view"],
  );
  assert.ok(importSummaryQuery.safeParse({ view: "summary", after: item.id }).success);
  assert.equal(importSummaryQuery.safeParse({ view: "summary", uid: "other" }).success, false);
});

test("ADR 025: each trade and customer report reads a single snapshot", () => {
  const gets = new Set(Object.values(contract.paths).map((path) => path.get?.operationId));
  for (const report of ["tradeList", "settlementDesk", "customerActions"]) {
    assert.ok(gets.has(report), report);
    assert.equal(transactionPolicy(report, false), "snapshot", report);
    assert.equal(transactionPolicy(report, true), "standard", report);
  }
});

test("ADR 031: published booklists and review status share a consistent read", () => {
  assert.equal(contract.paths["/admin/curriculum"].get.operationId, "curriculum");
  assert.equal(transactionPolicy("curriculum", false), "snapshot");
  assert.equal(transactionPolicy("decideRecipe", true), "standard");
});

test("ADR 032: stock reports use snapshots and only independent reviewers can inspect samples", () => {
  for (const [path, op] of [["/inventory/desk", "stockDesk"], ["/inventory/inspections", "inspectionCases"]]) {
    assert.equal(contract.paths[path].get.operationId, op);
    assert.equal(transactionPolicy(op, false), "snapshot");
  }
  for (const op of ["checkOpening", "cancelOpening", "countSeals", "purchase"])
    assert.equal(transactionPolicy(op, true), "standard");
  const inspect = contract.paths["/sample-openings/{id}/inspect"].post;
  assert.equal(inspect.operationId, "checkOpening");
  assert.deepEqual(inspect.description.split(" ").sort(), ["ADMIN", "MANAGER"]);
});

test("ADR 034: packing, bag history and transfer reports read consistent snapshots", () => {
  for (const [path, op] of [
    ["/packing","packingDesk"],
    ["/packing/{id}/history","packingHistory"],
    ["/sealed-transfers","bagTransfers"],
  ]) {
    assert.equal(contract.paths[path].get.operationId, op);
    assert.equal(transactionPolicy(op, false), "snapshot");
  }
  for (const op of ["bulkPack", "breakBag", "requestOpening", "sendBag", "receiveBag"])
    assert.equal(transactionPolicy(op, true), "standard");
});

test("ADR 042: offline conflicts and allocations share a read snapshot", () => {
  assert.equal(contract.paths["/admin/offline"].get.operationId, "offlineReview");
  assert.equal(transactionPolicy("offlineReview", false), "snapshot");
  for (const op of ["escalateOffline", "resolveOffline", "requestRecovery", "decideRecovery"])
    assert.equal(transactionPolicy(op, true), "standard");
});

test("ADR 059: invoice lookup, intent recovery and receipt PDF read one snapshot each", () => {
  for (const [path, op] of [
    ["/invoices/{id}", "invoice"],
    ["/sales/intents/{id}/recovery", "recovery"],
    ["/receipts/{id}/pdf", "pdf"],
  ]) {
    assert.equal(contract.paths[path].get.operationId, op);
    assert.equal(transactionPolicy(op, false), "snapshot");
    assert.equal(transactionPolicy(op, true), "standard");
  }
});

test("Order payment holds, bag checks and current offline grants use one snapshot per read", () => {
  for (const [path, op] of [
    ["/guest/orders/{id}", "track"],
    ["/bags/{id}", "bag"],
    ["/offline/current", "offlineStatus"],
  ]) {
    assert.equal(contract.paths[path].get.operationId, op);
    assert.equal(transactionPolicy(op, false), "snapshot");
    assert.equal(transactionPolicy(op, true), "standard");
  }
});
