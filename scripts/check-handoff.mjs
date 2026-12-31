// Validate current release identifiers independently of historical evidence blocks.
import { reviewJson, readEvidence } from "./review-json.mjs";
import { checkAuditSoak, checkPerformanceEvidence } from "./check-performance.mjs";
import { migrationPlan } from "../database/migrations.mjs";
import { candidateDigests } from "./candidate-digests.mjs";
import { recoveryTableCount } from "./recovery-controls.mjs";
import { resolve, sep } from "node:path";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const read = (path) => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
const reportJson = path => reviewJson(readEvidence(path));
const source = read("packages/contracts/openapi.yaml");
const contract = JSON.parse(source);
const version = contract.info.version;
const hash = createHash("sha256").update(source).digest("hex");
const operations = Object.values(contract.paths).flatMap((path) =>
  Object.values(path).map((o) => o.operationId),
);
const paths = Object.keys(contract.paths).length;
assert.equal(
  new Set(operations).size,
  operations.length,
  "Repeated operation ID",
);
const files = readdirSync("database")
  .filter((name) => /^\d{3}\.sql$/.test(name))
  .sort();
files.forEach((file, index) =>
  assert.equal(
    file,
    String(index + 1).padStart(3, "0") + ".sql",
    "Migration sequence gap",
  ),
);
const migration = files.at(-1).slice(0, 3);
const evidence = "evidence/v9-verification-" + version + ".txt";
const localSummary = "evidence/v9-local-summary-" + version + ".json";
const current = reportJson(localSummary);
assert.equal(current.candidate, version);
assert.equal(current.contractSha256, hash);
assert.equal(current.migration, Number(migration));
assert.equal(current.operations, operations.length);
assert.equal(current.paths, paths);
assert.equal(current.decision, "HOLD");
assert.equal(current.migrationDigest, candidateDigests().migrationDigest);

// Keep the recorded load, recovery and control results on the build that ran them.
// Verify the audited projections, then the three original admin quotation routes.
const baselineVersion = "9.37.0";
assert.equal(current.baseline, "evidence/v9-local-summary-" + baselineVersion + ".json");
const baseline = reportJson(current.baseline);
const baselineEvidence = read("evidence/v9-verification-" + baselineVersion + ".txt");
const prior = structuredClone(contract);
// Check the optional v2 offline fields before reconstructing the v1 contract.
// Already issued grants and pending receipts can still use the original shape.
{
  const allocate = prior.paths["/offline/grants"].post;
  const stock = allocate.requestBody.content["application/json"].schema.anyOf[1];
  const version2 = { type: "number", const: 2 };
  assert.deepEqual(stock.properties.pricingVersion, version2);
  assert.ok(!stock.required.includes("pricingVersion"));
  delete stock.properties.pricingVersion;

  const rule = {
    type: "object",
    properties: {
      id: { type: "string" },
      kind: { type: "string", enum: ["PERCENT", "AMOUNT"] },
      value: { type: "integer", exclusiveMinimum: 0, maximum: Number.MAX_SAFE_INTEGER },
      minimumPaise: { type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
    },
    required: ["id", "kind", "value", "minimumPaise"],
    additionalProperties: false,
  };
  const response = op => op.responses[200].content["application/json"].schema;
  for (const grant of [
    response(allocate),
    response(prior.paths["/offline/current"].get).properties.grant.anyOf[0],
    response(prior.paths["/admin/offline"].get).properties.items.items,
  ]) {
    const line = grant.properties.lines.items;
    assert.ok(!line.required.includes("pricing"));
    assert.deepEqual(line.properties.pricing, {
      type: "object",
      properties: { version: version2, counter: { anyOf: [rule, { type: "null" }] } },
      required: ["version", "counter"],
      additionalProperties: false,
    });
    delete line.properties.pricing;
  }
  assert.equal(createHash("sha256").update(JSON.stringify(prior, null, 2)).digest("hex"),
    current.beforeOfflinePricingSha256, "Unexpected contract change outside offline pricing");
  assert.ok(read(evidence).includes("beforeOfflinePricingSha256 " + current.beforeOfflinePricingSha256));
}
// The saved captures have a separate read contract, independent of the live report.
const walkthrough = "/admin/study-sources/walkthrough";
assert.deepEqual(Object.keys(prior.paths[walkthrough]), ["get"]);
const saved = prior.paths[walkthrough].get;
assert.equal(saved.operationId, "studyWalkthrough");
assert.equal(saved.description, "ADMIN");
assert.deepEqual(saved.security, [{session: []}, {bearer: []}]);
const captures = saved.responses[200].content["application/json"].schema;
assert.deepEqual(captures.required, ["screens", "requestId", "serverTime"]);
assert.equal(captures.properties.screens.minItems, 12);
assert.equal(captures.properties.screens.maxItems, 12);
delete prior.paths[walkthrough];
assert.equal(createHash("sha256").update(JSON.stringify(prior,null,2)).digest("hex"),current.beforeStudyWalkthroughSha256);
assert.ok(read(evidence).includes("beforeStudyWalkthroughSha256 " + current.beforeStudyWalkthroughSha256));
// Validate both new admin operations before recovering the exact preceding
// contract. Historical checks must still match the build that ran them.
const studyRoutes = [
  ["/admin/study-sources", "get", "studySources"],
  ["/admin/study-sources/check", "post", "runStudyChecks"],
];
const reportSchema = prior.paths[studyRoutes[0][0]].get.responses[200].content["application/json"].schema;
assert.deepEqual(reportSchema.required, ["state", "recent", "drills", "cooldown", "requestId", "serverTime"]);
assert.equal(reportSchema.properties.recent.maxItems, 12);
// Reconstruct the prior two-drill report without changing historical evidence.
const beforeRecovery = structuredClone(prior);
for (const [path, method] of studyRoutes) {
  const schema = beforeRecovery.paths[path][method].responses[200].content["application/json"].schema;
  const checks = schema.properties.drills.anyOf[0];
  assert.deepEqual(checks.required, ["single", "double", "recovery"]);
  const recovery = checks.properties.recovery;
  assert.deepEqual(recovery.required, ["outage", "withheld", "retry", "complete"]);
  assert.deepEqual(recovery.properties.outage, checks.properties.single.properties.lookup);
  assert.deepEqual(recovery.properties.retry.anyOf[0], checks.properties.single);
  delete checks.properties.recovery;
  checks.required.pop();
}
assert.equal(createHash("sha256").update(JSON.stringify(beforeRecovery,null,2)).digest("hex"),current.beforeStudyRecoverySha256);
assert.ok(read(evidence).includes("beforeStudyRecoverySha256 " + current.beforeStudyRecoverySha256));
for (const [path, method, id] of studyRoutes) {
  const route = prior.paths[path];
  assert.deepEqual(Object.keys(route), [method]);
  const op = route[method];
  assert.equal(op.operationId, id);
  assert.equal(op.description, "ADMIN");
  assert.deepEqual(op.security, [{session: []}, {bearer: []}]);
  assert.deepEqual(op.responses[200].content["application/json"].schema, reportSchema);
  if (method === "post") {
    const body = op.requestBody.content["application/json"].schema;
    assert.deepEqual(body.properties, {});
    assert.equal(body.additionalProperties, false);
  }
  delete prior.paths[path];
}
assert.equal(createHash("sha256").update(JSON.stringify(prior,null,2)).digest("hex"),current.beforeStudySourcesSha256);
assert.ok(read(evidence).includes("beforeStudySourcesSha256 " + current.beforeStudySourcesSha256));
// Restore just the validation delta so preceding transport checks stay reproducible.
const byName = Object.fromEntries(Object.values(prior.paths).flatMap(path =>
  Object.values(path).map(op => [op.operationId, op])));
const bodyOf = name => byName[name].requestBody.content["application/json"].schema;
const patternBefore = (schema, expected, previous) => {
  assert.equal(schema.pattern, expected);
  schema.pattern = previous;
};
for (const op of Object.values(byName)) {
  if (op.requestBody) patternBefore(op.parameters.find(p => p.name === "Idempotency-Key").schema,
    "^(?!\\.{1,2}$)[a-zA-Z0-9_.-]{1,100}$","^[a-zA-Z0-9_.-]{1,100}$");
}
const draftPattern = "^[1-9][0-9]{0,17}$";
const itemPattern = "^[\\w.-]{1,100}$";
for (const name of ["submitRequisition","supplyPlan","revisePlan"])
  patternBefore(byName[name].parameters.find(p => p.in === "path").schema,
    draftPattern,"^(?!\\.{1,2}$)[a-zA-Z0-9_.-]+$");
for (const field of [bodyOf("seal").properties.bagId, bodyOf("holdCart").properties.saleIntentId,
  bodyOf("quote").properties.saleIntentId,...bodyOf("checkout").anyOf.map(x => x.properties.saleIntentId)])
  patternBefore(field,"^(?!\\.{1,2}$)[\\w.-]{1,100}$",itemPattern);
patternBefore(bodyOf("payGuestRefund").properties.recipientCode,"^[a-fA-F0-9]{12}$","^[a-f0-9]{12}$");
const [singleBill, multiBill] = bodyOf("matchInvoice").anyOf;
for (const [properties,key] of [
  [bodyOf("collection").properties,"amountPaise"],
  [singleBill.properties,"unitPaise"],
  [multiBill.properties.lines.items.properties,"unitPaise"],
  [bodyOf("proposeCorrection").properties.lines.items.properties,"unitPaise"],
]) {
  assert.deepEqual(properties[key],{type:"integer",exclusiveMinimum:0,maximum:1e12});
  properties[key] = {type:"integer",minimum:0,maximum:1e12};
}
function undoQuery(name, field, constraints) {
  const p = byName[name].parameters.find(p => p.in === "query" && p.name === field);
  assert.deepEqual(p.schema,{type:"string",...constraints});
  p.schema = {type:"string"};
}
undoQuery("editionChecks","skuId",{pattern:itemPattern});
undoQuery("editionChecks","cursor",{pattern:draftPattern});
undoQuery("seasonalReport","location",{pattern:itemPattern});
undoQuery("seasonalReport","after",{minLength:1,maxLength:100});
for (const name of ["schoolProfit","profitExcel"])
  for (const field of ["schoolCode","location"]) undoQuery(name,field,{minLength:1,maxLength:100});
for (const name of ["financialBooks","financialExcel","schoolRegister","schoolExcel"])
  undoQuery(name,"location",{minLength:1,maxLength:150});
assert.equal(createHash("sha256").update(JSON.stringify(prior,null,2)).digest("hex"),current.beforeValidationSha256);
assert.ok(read(evidence).includes(current.beforeValidationSha256));
// Reverse only the transport annotations and the newly documented query fields.
// Preserve the exact hash used by all previous business and load checks.
assert.deepEqual(prior.components.headers.RequestId.schema, {type:"string", minLength:1});
assert.equal(prior.components.headers.RequestId.required,true);
delete prior.components.headers.RequestId;
assert.deepEqual(prior.components.headers,{});
delete prior.components.headers;
for (const path of Object.values(prior.paths)) {
  for (const [method,op] of Object.entries(path)) {
    if (op.operationId === "queue") {
      const query = op.parameters.filter(p => p.in === "query");
      assert.deepEqual(query.map(p => p.name), ["scope","q","grade","page"]);
      assert.ok(query.every(p => !p.required));
      op.parameters = op.parameters.filter(p => p.in !== "query");
    }
    for (const param of op.parameters) {
      if (param.in === "header" || param.in === "path") {
        assert.equal(param.required, param.name !== "X-Request-ID" || method === "post");
        assert.equal(param.schema.type,"string");
        param.required = true;
        param.schema = { type:"string" };
      } else if (["products","availability","stockHistory","editionHistory"].includes(op.operationId)) {
        param.schema = { type:"string" };
      }
    }
    for (const reply of Object.values(op.responses)) {
      assert.deepEqual(reply.headers["X-Request-ID"], {$ref:"#/components/headers/RequestId"});
      delete reply.headers["X-Request-ID"];
      if (!Object.keys(reply.headers).length) delete reply.headers;
    }
    const fallback = op.responses.default.content["application/json"];
    assert.deepEqual(fallback.schema, {$ref:"#/components/schemas/Error"});
    fallback.schema = {type:"object", required:["code","message","requestId","retryable"]};
    const json = op.responses[200].content["application/json"];
    if (!json) continue;
    assert.deepEqual(json.schema.required.splice(-2),["requestId","serverTime"]);
    if (json.example) {
      assert.equal(json.example.requestId,"T1");
      assert.equal(json.example.serverTime,"2026-01-01T00:00:00.000Z");
      delete json.example.requestId;
      delete json.example.serverTime;
    }
  }
}
assert.equal(createHash("sha256").update(JSON.stringify(prior,null,2)).digest("hex"),current.beforeTransportSha256);
assert.ok(read(evidence).includes(current.beforeTransportSha256));
const tradeHistory = prior.paths["/reports/trade-schools"].get.responses[200].content["application/json"].schema.properties.history.items;
for (const key of ["eventVersion", "eventYear"]) {
  const bound = key === "eventVersion" ? {exclusiveMinimum:0} : {minimum:0};
  assert.deepEqual(tradeHistory.properties[key], {
    anyOf:[{type:"integer", ...bound, maximum:Number.MAX_SAFE_INTEGER},{type:"null"}],
  });
  assert.equal(tradeHistory.required.filter(k => k === key).length, 1);
  delete tradeHistory.properties[key];
  tradeHistory.required = tradeHistory.required.filter(k => k !== key);
}
assert.equal(createHash("sha256").update(JSON.stringify(prior,null,2)).digest("hex"),current.beforeTradeYearSha256);
assert.ok(read(evidence).includes(current.beforeTradeYearSha256));
const payment = prior.paths["/admin/payment-cases"].get.responses[200].content["application/json"].schema.properties.items.items;
assert.deepEqual(payment.properties.latestConflict, {type:["number","null"]});
assert.equal(payment.required.filter(k=>k==="latestConflict").length,1);
delete payment.properties.latestConflict;
payment.required=payment.required.filter(k=>k!=="latestConflict");
assert.equal(createHash("sha256").update(JSON.stringify(prior,null,2)).digest("hex"),current.beforeConflictTimeSha256);
assert.ok(read(evidence).includes(current.beforeConflictTimeSha256));
function removePreview(schema) {
  assert.deepEqual(schema.properties.previewDigest, {type:"string",pattern:"^[a-f0-9]{64}$"});
  assert.equal(schema.required.filter(k=>k==="previewDigest").length,1);
  delete schema.properties.previewDigest;
  schema.required=schema.required.filter(k=>k!=="previewDigest");
}
const save = prior.paths["/admin/school-quotations/save"].post.requestBody.content["application/json"];
removePreview(save.schema.properties.expected);
const simulation = prior.paths["/admin/quotation-simulator"].post.responses[200].content["application/json"].schema;
removePreview(simulation);
assert.deepEqual(simulation.properties.schoolName,{anyOf:[{type:"string",minLength:1},{type:"null"}]});
assert.equal(simulation.required.filter(k=>k==="schoolName").length,1);
delete simulation.properties.schoolName;
simulation.required=simulation.required.filter(k=>k!=="schoolName");
assert.equal(save.example.expected.previewDigest,"0".repeat(64));
delete save.example.expected.previewDigest;
assert.equal(createHash("sha256").update(JSON.stringify(prior,null,2)).digest("hex"),current.mergedContractSha256);
const freeze = prior.paths["/reports/statement-archive"].post.requestBody.content["application/json"];
const preview = prior.paths["/reports/party-statement"].get.responses[200].content["application/json"];
for (const {schema} of [freeze, preview]) removePreview(schema);
assert.match(freeze.example.previewDigest,/^[a-f0-9]{64}$/);
delete freeze.example.previewDigest;
assert.equal(createHash("sha256").update(JSON.stringify(prior,null,2)).digest("hex"),current.returnsContractSha256);
assert.ok(read(evidence).includes(current.returnsContractSha256));
// Verify the previous audited contract before reconstructing the earlier
// quotation and 9.37 contracts. Each step removes only the documented fields.
const responseBody = op => op.responses[200].content["application/json"].schema.properties;
const actions = prior.paths["/customer-actions"].get;
assert.equal(actions.operationId,"customerActions");
assert.deepEqual(actions.parameters.filter(p=>p.in==="query"),[
  {name:"party",in:"query",required:false,schema:{type:"string",maxLength:100}},
]);
actions.parameters=actions.parameters.filter(p=>p.in!=="query");
const familyAccessHash=createHash("sha256").update(JSON.stringify(prior,null,2)).digest("hex");
assert.equal(familyAccessHash,current.familyAccessContractSha256,"Unexpected change outside the return account filter");
assert.ok(read(evidence).includes(familyAccessHash));
const access = prior.paths["/admin/guest-access"].get;
assert.equal(access.operationId,"guestAccessDesk");
assert.deepEqual(access.parameters.filter(p=>p.in==="query"),[
  {name:"q",in:"query",required:false,schema:{type:"string",default:"",maxLength:100}},
  {name:"scope",in:"query",required:false,schema:{type:"string",default:"all",enum:["all","open","ready"]}},
  {name:"page",in:"query",required:false,schema:{type:"string",default:"1",pattern:"^[1-9][0-9]{0,7}$"}}
]);
access.parameters=access.parameters.filter(p=>p.in!=="query");
const accessBody=access.responses[200].content["application/json"];
assert.deepEqual(accessBody.example,{items:[],hasMore:false});
assert.deepEqual(accessBody.schema.required,["items","hasMore"]);
assert.deepEqual(accessBody.schema.properties.hasMore,{type:"boolean"});
delete accessBody.schema.properties.hasMore;
accessBody.schema.required=["items"];
accessBody.example={items:[]};
const tradeHash=createHash("sha256").update(JSON.stringify(prior,null,2)).digest("hex");
assert.equal(tradeHash,current.tradeContractSha256,"Unexpected change outside family access pagination");
assert.ok(read(evidence).includes(tradeHash));
for (const [path,id] of [["/trade","tradeList"],["/customer-settlements","settlementDesk"]]) {
  const op = prior.paths[path].get;
  assert.equal(op.operationId,id);
  const isTrade = id === "tradeList";
  const text = {type:"string",default:"",maxLength:100};
  const page = {type:"string",default:"1",pattern:"^[1-9][0-9]{0,7}$"};
  const scope = {type:"string",default:"all",enum:["all","review","outstanding","overdue"]};
  const fields = isTrade ? {account:text,q:text,scope,page,pendingPage:page} : {party:text};
  assert.deepEqual(op.parameters.filter(p=>p.in==="query"),
    Object.entries(fields).map(([name,schema])=>({name,in:"query",required:false,schema})));
  op.parameters=op.parameters.filter(p=>p.in!=="query");
  const body = op.responses[200].content["application/json"];
  const schema = body.schema;
  if(isTrade) {
    assert.deepEqual(body.example,{items:[],pending:[],accounts:[],hasMore:false,pendingMore:false});
    body.example={items:[],pending:[]};
    assert.deepEqual(schema.properties.accounts.items.required,["debtor","postedPaise","overduePaise"]);
    for(const field of ["hasMore","pendingMore"])assert.deepEqual(schema.properties[field],{type:"boolean"});
  } else {
    const invoice = schema.properties.invoices.items;
    assert.deepEqual(invoice.required,["id","version","debtor","reference","channel","confirmed_by","outstanding","stock_from","lines"]);
    assert.deepEqual(Object.keys(invoice.properties.lines.items.properties),["skuId","quantity","unitPaise"]);
  }
  for(const field of isTrade?["accounts","hasMore","pendingMore"]:["invoices"]) {
    assert.ok(schema.required.includes(field));
    schema.required=schema.required.filter(k=>k!==field);
    delete schema.properties[field];
  }
}
const workHash = createHash("sha256").update(JSON.stringify(prior,null,2)).digest("hex");
assert.equal(workHash,current.workContractSha256,"Unexpected change outside trade and settlement pagination");
assert.ok(read(evidence).includes(workHash));
for(const [path,id] of [["/credit-quotes","creditQuotes"],["/packing-requests","packingRequests"]]){
  const op = prior.paths[path].get;
  assert.equal(op.operationId,id);
  const cursor = {type:"string", pattern:"^[1-9][0-9]{0,18}$"};
  assert.deepEqual(op.parameters.filter(p=>p.in==="query"),[
    {name:"q",in:"query",required:false,schema:{type:"string",maxLength:100,default:""}},
    {name:"scope",in:"query",required:false,schema:{type:"string",enum:["all","open"],default:"all"}},
    {name:"before",in:"query",required:false,schema:cursor},
  ]);
  const reply = op.responses[200].content["application/json"].schema;
  assert.deepEqual(reply.required, ["items"]);
  assert.deepEqual(reply.properties.nextBefore, cursor);
  op.parameters=op.parameters.filter(p=>p.in!=="query");
  delete reply.properties.nextBefore;
}
const staffHash = createHash("sha256").update(JSON.stringify(prior,null,2)).digest("hex");
assert.equal(staffHash,current.staffContractSha256,"Unexpected change outside work queue pagination");
assert.ok(read(evidence).includes(staffHash));
const supplier = prior.paths["/admin/supplier-bank"].get;
assert.equal(supplier.operationId, "supplierBank");
const directory = prior.paths["/admin/staff"].get;
assert.equal(directory.operationId,"staffAccess");
assert.deepEqual(directory.parameters.filter(p => p.in==="query"),[
  {name:"q",in:"query",required:false,schema:{type:"string",maxLength:100,default:""}},
  {name:"scope",in:"query",required:false,schema:{type:"string",enum:["all","active","pending","closed"],default:"all"}},
  {name:"page",in:"query",required:false,schema:{type:"string",pattern:"^[1-9][0-9]{0,7}$",default:"1"}}
]);
directory.parameters = directory.parameters.filter(p => p.in!=="query");
const directorySchema = directory.responses[200].content["application/json"].schema;
for(const field of ["page","hasMore"]){
  assert.ok(directorySchema.required.includes(field));
  assert.deepEqual(directorySchema.properties[field],responseBody(supplier)[field]);
  directorySchema.required = directorySchema.required.filter(k => k !== field);
  delete directorySchema.properties[field];
}
const stockHash = createHash("sha256").update(JSON.stringify(prior, null, 2)).digest("hex");
assert.equal(stockHash,current.stockContractSha256,"Unexpected change outside staff pagination");
assert.ok(read(evidence).includes(stockHash));
const inventory = prior.paths["/inventory/desk"].get;
assert.equal(inventory.operationId,"stockDesk");
const inventoryQuery = inventory.parameters.filter(p => p.in === "query");
assert.equal(inventoryQuery.length,9);
const inventorySchema = inventory.responses[200].content["application/json"].schema;
const queues = inventorySchema.properties.pages;
assert.ok(inventorySchema.required.includes("pages"));
for (const [prefix, key] of [["transfer","transfers"],["purchase","purchases"],["count","checks"]]) {
  for(const suffix of ["Query","Scope","Page"]){
    const input = inventoryQuery.find(p => p.name === prefix + suffix);
    assert.equal(input.required,false);
    assert.deepEqual(input.schema, suffix === "Query" ? { type:"string", default:"", maxLength:100 }
      : suffix === "Scope" ? { type:"string", default:"all", enum:["open","all"] }
      : { type:"string", default:"1", pattern:"^[1-9][0-9]{0,7}$" });
  }
  assert.ok(queues.required.includes(key));
  const meta = queues.properties[key];
  assert.deepEqual(meta.required, ["page","hasMore"]);
  for (const field of meta.required)
    assert.deepEqual(meta.properties[field], responseBody(supplier)[field]);
}
inventory.parameters = inventory.parameters.filter(p => p.in !== "query");
delete inventorySchema.properties.pages;
inventorySchema.required = inventorySchema.required.filter(k => k !== "pages");
const ledgerHash = createHash("sha256").update(JSON.stringify(prior, null, 2)).digest("hex");
assert.equal(ledgerHash, current.supplierLedgerContractSha256, "Unexpected change outside stock pagination");
assert.ok(read(evidence).includes(ledgerHash));
const ledger = prior.paths["/admin/supplier-ledger"].get;
assert.equal(ledger.operationId, "supplierDesk");
assert.deepEqual(ledger.parameters.filter(p => p.in === "query"),
  supplier.parameters.filter(p => p.in === "query" && p.name !== "paymentsPage"));
ledger.parameters = ledger.parameters.filter(p => p.in !== "query");
const ledgerSchema = ledger.responses[200].content["application/json"].schema;
for (const field of ["page", "hasMore"]) {
  assert.deepEqual(ledgerSchema.properties[field], responseBody(supplier)[field]);
  assert.ok(ledgerSchema.required.includes(field));
  delete ledgerSchema.properties[field];
  ledgerSchema.required = ledgerSchema.required.filter(name => name !== field);
}
const supplierHash = createHash("sha256").update(JSON.stringify(prior, null, 2)).digest("hex");
assert.equal(supplierHash, current.supplierBankContractSha256, "Unexpected change outside ledger pagination");
assert.ok(read(evidence).includes(supplierHash));
const debit = responseBody(supplier).lines.items;
assert.deepEqual(debit.properties.version, responseBody(supplier).page);
assert.ok(debit.required.includes("version"));
delete debit.properties.version;
debit.required = debit.required.filter(field => field !== "version");
const catalogueHash = createHash("sha256").update(JSON.stringify(prior, null, 2)).digest("hex");
assert.equal(catalogueHash, current.catalogueContractSha256, "Unexpected change outside supplier debit revision");
assert.ok(read(evidence).includes(catalogueHash));
const importList = prior.paths["/imports"].get;
assert.equal(importList.operationId, "imports");
assert.deepEqual(importList.parameters.filter(p => p.in === "query").map(p => p.name), ["view","after"]);
importList.parameters = importList.parameters.filter(p => p.in !== "query");
const list = responseBody(importList);
const formats = list.items.anyOf;
assert.equal(formats.length, 2);
assert.equal(formats[0].maxItems, 25);
assert.deepEqual(formats[0].items.required, ["id","uid","version","titleCount"]);
assert.equal(formats[0].items.additionalProperties, false);
assert.deepEqual(Object.keys(formats[0].items.properties), formats[0].items.required);
assert.ok(list.nextCursor);
list.items = formats[1];
delete list.nextCursor;
const drawer = responseBody(prior.paths["/reports/shift-control"].get).counts.items;
for (const name of ["latest","attempt","discrepancy","status"]) {
  assert.ok(Object.hasOwn(drawer.properties, name));
  assert.ok(drawer.required.includes(name));
  delete drawer.properties[name];
  drawer.required = drawer.required.filter(field => field !== name);
}
const archiveHash = createHash("sha256").update(JSON.stringify(prior, null, 2)).digest("hex");
assert.equal(archiveHash, current.quotationContractSha256, "Unexpected change outside the two reviewed GET projections");
assert.ok(read(evidence).includes(archiveHash));
const additions = [
  ["/admin/school-quotations", "get", "schoolQuotations"],
  ["/admin/school-quotations/save", "post", "saveSchoolQuotation"],
  ["/admin/school-quotations/{id}/school.pdf", "get", "schoolQuotationPdf"],
];
for (const [path, method, id] of additions) {
  const route = prior.paths[path];
  assert.deepEqual(Object.keys(route), [method]);
  assert.equal(route[method].operationId, id);
  assert.equal(route[method].description, "ADMIN");
  delete prior.paths[path];
}
assert.equal(createHash("sha256").update(JSON.stringify(prior, null, 2)).digest("hex"), current.priorContractSha256);
const previous = { ...prior, info: { ...prior.info, version: baselineVersion } };
const previousHash = createHash("sha256").update(JSON.stringify(previous, null, 2)).digest("hex");
assert.equal(baseline.candidate, baselineVersion);
assert.equal(baseline.contractSha256, previousHash, "Unexpected changes to existing operations");
assert.equal(baseline.migration + 2, current.migration);
const quotationSQL = migrationPlan([]).slice(0, baseline.migration + 1).map(({name,hash}) => [name,hash]);
assert.equal(current.quotationMigrationDigest, createHash("sha256").update(JSON.stringify(quotationSQL)).digest("hex"));
assert.ok(baselineEvidence.includes(previousHash));
assert.ok(baselineEvidence.includes(current.baseline));
assert.ok(read("docs/ops/external-validation.md").includes("apply through " + migration + "."), "External validation migration mismatch");
const readiness = read("docs/V9_PRODUCTION_READINESS.md");
const performanceReport = read("docs/V9_PERFORMANCE_REPORT.md");
checkAuditSoak(reportJson("evidence/v9-soak-126.json"), performanceReport);
for (const name of ["queue-pilots", "soak"])
  assert.ok(performanceReport.includes("](../evidence/v9-" + name + "-123.json)"));
checkPerformanceEvidence(reportJson("evidence/v9-queue-pilots-123.json"),
  reportJson("evidence/v9-soak-123.json"), performanceReport, baselineVersion);
assert.ok(readiness.includes("../" + evidence) && readiness.includes("../" + localSummary));
const controlPath = "evidence/v9-38-local-controls.json";
assert.ok(readiness.includes("../"+controlPath), "Missing controls report");
const local = reportJson(controlPath);
assert.equal(local.api,baselineVersion);
assert.equal(version, local.milestone + ".0");
assert.equal(local.migration,baseline.migration);
assert.equal(local.integration.contractDigest,previousHash);
const newStudyRoutes = studyRoutes.length + 1; // two monitor operations and one walkthrough
assert.equal(local.integration.operations,operations.length - additions.length - newStudyRoutes);
assert.equal(local.integration.paths,paths - additions.length - newStudyRoutes);
assert.match(local.contractDigest, /^[a-f0-9]{64}$/);
const originalSQL = migrationPlan([]).slice(0,baseline.migration).map(({name,hash}) => [name,hash]);
assert.equal(local.migrationDigest,createHash("sha256").update(JSON.stringify(originalSQL)).digest("hex"));
assert.equal(local.decision,"HOLD");
for (const suite of [local.full,local.targeted,local.localStaging,local.isolatedProductionProfileAndExternal]) {
  assert.ok(Number.isInteger(suite.tests) && suite.tests > 0);
  assert.equal(suite.tests,suite.pass);
  assert.equal(suite.fail,0);
  assert.equal(suite.skipped,0);
}
assert.ok(readiness.includes("../evidence/"+local.smoke));
assert.equal(local.full.ordinaryReconciliation.ok,true);
assert.ok(readiness.includes("compares " + recoveryTableCount + " financial and operational tables"), "Recovery scope mismatch");
assert.ok(read("NBBH-Progress-V9.md").includes("source comparisons across " + recoveryTableCount + " tables for restore and " + (recoveryTableCount - 1) + " for deployment"), "Recovery progress scope mismatch");
assert.ok(read("docs/V9_DISASTER_RECOVERY.md").includes("ordered row hashes of " + recoveryTableCount + " tables"), "Recovery runbook scope mismatch");
assert.ok(read("docs/ops/service-9.37.md").includes("070–" + migration + " after 069"), "Stale operator migration range");
for (const [, label, href] of readiness.matchAll(/\[([^\]]+)\]\(([^)#]+)(?:#[^)]*)?\)/g)) {
  if (/^https?:\/\//.test(href)) continue;
  const file = resolve("docs", href);
  assert.ok(file.startsWith(resolve(".") + sep) && statSync(file).isFile(), "Missing readiness link " + href);
  const trial = /v9-(?:queue-pilots|queue-smoke|soak)-(\d+)\.json$/.exec(href);
  if (trial) {
    const data = reportJson(file);
    const actual = data.migration;
    if (href.includes("queue-smoke-")) {
      const {setup,result,afterDrain,latency} = data;
      assert.ok(label.includes("smoke") && setup.rounds === 1 && setup.sessions === 25, "Smoke scope mismatch");
      assert.equal(data.contract,baselineVersion);
      assert.equal(result.failures,0);
      assert.equal(result.sales,9);
      assert.equal(result.orders,8);
      assert.equal(afterDrain.ok,true);
      assert.equal(afterDrain.pending,"0");
      assert.equal(afterDrain.stockDrift,"0");
      assert.equal(afterDrain.invoices,String(result.sales+result.orders));
      assert.equal(afterDrain.receipts,afterDrain.invoices);
      assert.deepEqual(latency.map(x=>x.operation).sort(),["approval","checkout","guest","queue"]);
      for (const metric of latency)
        assert.equal(metric.count,metric.operation==="checkout"?result.sales:result.orders);
    }
    assert.equal(actual, Number(trial[1]), "Trial migration mismatch");
    assert.ok(actual <= Number(migration) && label.includes("migration " + actual), "Trial label mismatch");
  }
}
assert.ok(read(evidence).includes(localSummary), "Missing local evidence reference");
// Check the consistency of a linked local report. It cannot grant deployment approval.
{
  assert.equal(baseline.preIntegrationContract,local.contractDigest);
  assert.ok(baselineEvidence.includes(local.contractDigest));
  const report = baseline.preMerge;
  assert.ok(report, "Missing pre-merge results");
  assert.equal(report.candidate,baselineVersion);
  assert.equal(baseline.decision,"HOLD");
  assert.equal(report.decision,"HOLD");
  assert.equal(report.migration,105);
  assert.ok(baselineEvidence.includes(report.contractSha256));
  assert.deepEqual(baseline.upgradeFixtures,["school","erp","shop","merged","bookshop","local37"]);
  const names = report.recovery.suites.map((s) => s.suite);
  assert.ok(names.length && new Set(names).size === names.length);
  assert.equal(report.groups.recovery.reconciliationReports, 2 * names.length);
  assert.ok(
    report.recovery.suites.every((s) => s.sourceAndRestoreMatch === true),
  );
  // The summary prose predates the migration 124 rerun. Validate each
  // structured comparison against its own migration and reject reused copies.
  const sources = new Set();
  for (const [record, expectedMigration] of [
    [baseline.recoveryAt123, 123],
    [baseline.postMergeRecovery, baseline.migration],
  ]) {
    const pairs = record?.pairs;
    assert.ok(Array.isArray(pairs), "Missing post-merge restore evidence");
    assert.equal(record.migration, expectedMigration);
    assert.deepEqual(pairs.map(p => p.suite).sort(), [...names, "controls"].sort());
    for (const pair of pairs) {
      assert.match(pair.source, /^[a-f0-9]{64}$/);
      assert.ok(!sources.has(pair.source), "Repeated recovery digest for " + pair.suite);
      sources.add(pair.source);
      assert.equal(pair.restored, pair.source, "Restore mismatch for " + pair.suite);
    }
  }
  const { pilot, planning } = report;
  assert.equal(pilot.failures, 0);
  assert.equal(pilot.resources.pending, 0);
  assert.equal(pilot.sales,270);
  assert.equal(pilot.orders,240);
  assert.deepEqual(pilot.latency.map(s => s.operation).sort(),["approval","checkout","guest","queue"]);
  const counts = new Map(pilot.latency.map((s) => [s.operation, s.count]));
  assert.equal(counts.get("checkout"), pilot.sales);
  for (const op of ["approval", "guest", "queue"])
    assert.equal(counts.get(op), pilot.orders);
  assert.ok(planning.sweeps.length > 0);
  for (const sweep of planning.sweeps) {
    assert.equal(sweep.eligible, sweep.generated);
    for (const key of ["missed", "incorrect", "duplicates"])
      assert.equal(sweep[key], 0);
  }
  console.log("PASS linked local evidence", baselineVersion, sources.size, "recovery pairs across migrations 123 and 124");
}
for (const file of [
  "docs/backend/handoff.md",
  "docs/frontend/progress.md",
  evidence,
  "docs/V9_PRODUCTION_READINESS.md",
  "NBBH-Progress-V9.md",
  "README.md",
]) {
  const header = read(file).split("\n").slice(0, 6).join("\n");
  assert.ok(header.includes(version), file + " release mismatch");
  if (
    file === "docs/backend/handoff.md" ||
    file === "docs/frontend/progress.md" ||
    file === evidence
  )
    assert.ok(header.includes(hash), file + " fingerprint mismatch");
  if (file !== "docs/frontend/progress.md")
    assert.match(
      header,
      new RegExp("(?:through (?:migration )?|001–)" + migration + "\\b"),
      file + " migration mismatch",
    );
  if (file === "docs/backend/handoff.md" || file === evidence || file === "README.md") {
    assert.ok(
      header.includes(operations.length + " operations"),
      file + " operation count mismatch",
    );
    assert.ok(header.includes(paths + " paths"), file + " path count mismatch");
  }
}
console.log(
  "PASS handoff",
  version,
  migration,
  operations.length,
  "operations",
  paths,
  "paths",
);
