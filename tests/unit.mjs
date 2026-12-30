import { test } from "node:test";
import { parseBooklistRows } from "../packages/booklist-paste.ts";
test("Pasted booklists preserve column boundaries and require exact fields", () => {
  const row = "BK1\t100\t Edition 1 \tYES";
  assert.deepEqual(parseBooklistRows(row + "\r\n"), [
    {skuId:"BK1", quantity:100, edition:"Edition 1", optional:true},
  ]);
  for (const bad of ["\t" + row, row + "\t\n", row + "\n" + row, row.replace("100","101"),
    row.replace("Edition 1","x".repeat(81)), row.replace("BK1","BAD SKU"), row.replace("YES","")])
    assert.throws(() => parseBooklistRows(bad), /spreadsheet row/);
});
import assert from "node:assert/strict";
import { money, paise } from "../packages/ui/rupees.ts";
test("rupee entry and display keep paise through the safe integer boundary", () => {
  for (let k = 0; k < 100; k++) {
    const n = Number.MAX_SAFE_INTEGER - k;
    const value = String(n).slice(0, -2) + "." + String(n).slice(-2);
    assert.equal(paise(value), n);
    assert.equal(money(n).replace(/[₹,]/g, ""), value);
    assert.equal(money(-n).replace(/[₹,]/g, ""), "-" + value);
  }
  assert.equal(paise("000.1"), 10);
  assert.equal(money(undefined), "Unknown");
  for (const s of ["90071992547409.92", "1.005", "-0.00", "10e3"]) assert.throws(() => paise(s));
});
import { routes } from "../packages/contracts/index.ts";
import { allocate } from "../packages/sorting.ts";
import { project, timeline } from "../packages/workflow.ts";
import { prepareReplay, receiptCells, receiptColumns } from "../packages/training.ts";
import { trainingResponse } from "../packages/contracts/training.ts";
import QR from "../apps/admin/qr/index.js";
import Blocks from "../apps/admin/qr/QRRSBlock.js";
import decode from "jsqr";
test("label QR block totals and independent decoder agree for short, long and multilingual data", () => {
  for (let version = 1; version <= 40; version++) {
    const totals = [0,1,2,3].map(level => Blocks.getRSBlocks(version,level)
      .reduce((n,b)=>n+b.totalCount,0));
    assert.equal(new Set(totals).size, 1, "QR version " + version);
  }
  for (const [version,level,data] of [[-1,0,"RV-05-B"],[-1,0,"X".repeat(100)],
    [-1,0,"বাংলা · हिन्दी"],[15,2,"NBBH".repeat(48)]]) {
    const qr = new QR(version,level);
    qr.addData(data);
    qr.make();
    const n = qr.getModuleCount(), scale = 5, size = (n + 8) * scale;
    const pixels = new Uint8ClampedArray(size * size * 4).fill(255);
    for (let y=0; y<n*scale; y++) for (let x=0; x<n*scale; x++) {
      if (!qr.isDark(Math.floor(y/scale),Math.floor(x/scale))) continue;
      const i = 4*((y+4*scale)*size+x+4*scale);
      pixels.fill(0,i,i+3);
    }
    assert.equal(decode(pixels,size,size)?.data, data);
  }
});

test("Workflow counts 105 complete sets until the last ten maths books arrive", () => {
  const lists = [
    ["LV-05-H", 40, "MATH5", "HIN5"],
    ["LV-06-H", 25, "ENG6", "SCI6"],
    ["RV-05-B", 30, "MATH5", "BEN5"],
    ["RV-06-B", 20, "ENG6", "COMP6"],
  ];
  const plans = lists.map(([id, , a, b]) => ({
    id, items: [a, b].map((skuId) => ({ skuId, quantity: 1 })),
  }));
  const bins = lists.map(([id, target]) => ({ id, recipeId: id, target }));
  const place = (binId, skuId, quantity) => ({
    kind: "PLACE", binId, recipeId: binId, skuId, quantity,
  });
  const first = lists.flatMap(([id, n, a, b]) => [
    place(id, a, id === "RV-05-B" ? 20 : n), place(id, b, n),
  ]);
  const extra = place("RV-05-B", "MATH5", 10);
  const replay = (moves) => project(plans, bins, moves);
  assert.equal(replay(first).total.sorted, 105);
  const full = [...first, extra, { ...extra, kind: "SEND" }, { ...extra, kind: "ACK" }];
  assert.deepEqual(replay(full).lanes.map((l) => l.sorted), [40, 25, 30, 20]);
  assert.equal(replay(full).total.assigned, 230);
  assert.equal(replay(full).total.sorted, 115);
  assert.equal(replay(first).total.sorted, 105);
});

test("empty recipes contribute no complete sets and duplicate scans follow receipts", () => {
  const plan = { id: "p", items: [] };
  assert.equal(project([plan], [{ recipeId: "p", target: 3 }], []).total.sorted, 0);
  const at = "2030-01-01T10:00:00Z";
  const events = [
    { kind: "DENIED", cause: "DUPLICATE", at },
    { kind: "RECEIVE", at },
    { kind: "DENIED", cause: "SEAL", at },
  ];
  assert.deepEqual(timeline({ events }), [events[2], events[1], events[0]]);
});
test("Replay separates blocked scans, school rejections, replacements and onward receipts",()=>{
  const plans=[{id:"A5",schoolId:"A"},{id:"A6",schoolId:"A"}];
  const leg=(kind,transfer,recipeId,extra={})=>({kind,transfer,recipeId,site:"A",...extra});
  const failed=[
    leg("PACK","","A5"),leg("UNPACK","","A5"),leg("PACK","","A5"),
    leg("DISPATCH","original","A5"),leg("DENIED","original","A5"),
    leg("REJECT","original","A5"),
  ];
  const snapshot=rows=>project(plans,[],rows).total;
  const before=snapshot(failed.slice(0,-1));
  assert.deepEqual([before.packed,before.retired,before.denied,before.school.inTransit,before.school.rejections],[2,1,1,1,0]);
  const after=snapshot(failed);
  assert.deepEqual([after.school.rejections,after.school.inTransit,after.school.returns],[1,0,0]);
  const returned=[...failed,leg("RETURN","original","A5")];
  assert.equal(snapshot(returned).school.returns,1);
  const replacement=[...returned,leg("PACK","","A6"),leg("DISPATCH","new","A6",{replacement:true})];
  const pending=snapshot(replacement).school;
  assert.deepEqual([pending.originals,pending.attempts,pending.inTransit,pending.replacementsReceived],[1,2,1,0]);
  const delivered=[...replacement,leg("RECEIVE","new","A6",{replacement:true,seal:"demo"}),
    leg("DISPATCH","onward","A6",{site:"campus"}),leg("RECEIVE","onward","A6",{site:"campus",seal:"demo2"})];
  const final=project(plans,[],delivered);
  assert.equal(final.total.received,2);
  assert.deepEqual(final.total.school,{attempts:2,originals:1,rejections:1,returns:1,received:1,matched:1,replacementsReceived:1,inTransit:0});
  assert.equal(final.lanes[0].school.received,0);
  assert.equal(final.lanes[1].school.replacementsReceived,1);
  assert.equal(snapshot(failed).school.received,0);
});

test("checkout rejects missing acknowledgement and unsupported tender", () => {
  const b = {
    shiftId: "S",
    saleIntentId: "I",
    quoteId: "Q",
    tenders: [{ kind: "CASH", amountPaise: 10000 }],
    handoverConfirmed: true,
  };
  for (const x of [
    { handoverConfirmed: false },
    { tenders: [{ kind: "UPI", amountPaise: 10000 }] },
    { tenders: [{ kind: "CASH", amountPaise: 0.5 }] },
    { tenders: [{ kind: "CASH", amountPaise: 0 }] },
    { tenders: [{ kind: "CARD", amountPaise: 10000 }] },
    { tenders: [{ kind: "CARD", amountPaise: 10000, reference: "SLIP-1" }, { kind: "CASH", amountPaise: 1 }, { kind: "CARD", amountPaise: 1, reference: "SLIP-2" }] },
    { role: "ADMIN" },
  ])
    assert.equal(routes.checkout[3].safeParse({ ...b, ...x }).success, false);
  assert.ok(routes.checkout[3].safeParse(b).success);
  assert.ok(
    routes.checkout[3].safeParse({
      ...b,
      tenders: [
        { kind: "CASH", amountPaise: 6000 },
        { kind: "CARD", amountPaise: 4000, reference: "SLIP-1" },
      ],
    }).success,
  );
  assert.ok(
    routes.checkout[3].safeParse({
      ...b,
      tenders: [{ kind: "CARD", amountPaise: 10000, reference: "SLIP-1" }],
    }).success,
  );
  assert.equal(routes.proposeCounterDiscount[2], "ADMIN");
  assert.equal(routes.decideCounterDiscount[4], true);
});
test("only reviewed guest quote routes are exposed among restricted integrations", () => {
  const exposed = Object.entries(routes)
    .filter(([, r]) => /assistant|providers|ocr|payments/i.test(r[1]))
    .map(([name, [area, path, role, , versioned]]) => [
      name, area, path, role, versioned,
    ]);
  assert.deepEqual(exposed, [
    ["previewGuestChange", "A16", "guest/orders/{id}/assistant/interpret", "GUEST", true],
    ["confirmGuestChange", "A16", "guest/orders/{id}/assistant/confirm", "GUEST", true],
  ]);
  assert.equal(routes.confirmGuestChange[3].safeParse({
    proposalId: "test-proposal", reviewed: false,
  }).success, false);
});
import { dryRun } from "../scripts/history.mjs";
import { readFileSync } from "node:fs";
import { plan, reorder } from "../packages/planning.ts";
test("legacy adapter deterministic and archive only", () => {
  const raw = readFileSync("demo/legacy.json", "utf8");
  const x = dryRun(raw);
  assert.deepEqual(x, dryRun(raw));
  assert.equal(x.postingAllowed, false);
  assert.equal(x.totals[0].cashPaise + x.totals[0].unverifiedUpiPaise, 1200000);
  const r = JSON.parse(raw)[0];
  assert.equal(dryRun(JSON.stringify([r, r])).issues[0].reason, "DUPLICATE");
});
test("component planning keeps all students", () =>
  assert.deepEqual(plan(180, 9500, 15, [6000, 4000]), {
    pupils: 186,
    units: [112, 74],
  }));
test("reorder preserves offsetting balances and rejects unsafe pack totals", () => {
  const max = Number.MAX_SAFE_INTEGER;
  assert.equal(reorder(max, 2, max, 0, 0, 1).need, 2);
  assert.throws(() => reorder(0, 2, max, 0, 0, 1), /Check policy/);
  assert.throws(() => reorder(0, 0, max, 0, 0, 2), /Check policy/);
});
test("V07 inbound conversion never doubles demand", () => {
  for (const args of [
    [0, 3, 20, 5],
    [5, 3, 20, 0],
  ])
    assert.deepEqual(reorder(...args, 8, 6), {
      need: 18,
      transfer: 8,
      purchase: 12,
      excess: 2,
    });
});
import { mock } from "../scripts/mock.mjs";
import { call, fingerprint } from "../packages/api-client/index.ts";
import { createHash } from "node:crypto";
test("Sorting carries partial cartons and lots forward while overdue and late copies stay under review", () => {
  const day = d => "2027-01-0" + d;
  const bin = (label, due, sets, active = true) => ({
    id: label, label, due: day(due), active, school: label, sets, variant: "5",
    items: [{ skuId: "R", title: "Reader", edition: "2027", quantity: 1, placed: 0, sent: 0 }],
  });
  const first = bin("A", 2, 4);
  Object.assign(first.items[0], { quantity: 2, placed: 1, sent: 1 });
  const bins = [bin("D", 4, 3), bin("C", 3, 6), bin("Z", 1, 30, false), first, bin("B", 3, 5)];
  const stacks = [
    { carton: "EC1", skuId: "R", units: 2 },
    { carton: "EC2", skuId: "R", units: 5 },
    { carton: "EC3", skuId: "X", units: 3 },
  ];
  const supply = [{ skuId: "R", publisher: "P", free: 1, incoming:
    [[4,4], [1,2], [2,6], [7,2]].map(([d, quantity]) => ({ eta: day(d), quantity })) }];
  const before = structuredClone({ bins, stacks, supply });
  const answer = allocate(bins, stacks, supply, day(2));
  assert.deepEqual(answer.routes.map(r => [r.label, r.carton, r.units]), [
    ["A","EC1",2], ["A","EC2",4], ["B","EC2",1], ["B","",1],
  ]);
  assert.deepEqual(answer.coverage.map(r => [r.label, r.assigned, r.available, r.forecast]), [
    ["A",1,4,4], ["B",0,2,5], ["C",0,0,3], ["D",0,0,3],
  ]);
  assert.deepEqual(answer.needs, [{
    skuId: "R", publisher: "P", required: 20, dock: 7, loose: 1,
    timely: 9, review: 5, pending: 0, gap: 3,
  }]);
  assert.deepEqual(answer.surplus, [stacks[2]]);
  assert.deepEqual({ bins, stacks, supply }, before);
});

test("Eastern Carrier recording matches all 17 checkpoints, 115 receipts and the original report", () => {
  const read = (name) =>
    JSON.parse(readFileSync("apps/api/training/" + name + ".json"));
  const saved = {
    workflow: read("eastern-carrier"),
    report: read("reconciliation"),
  };
  const { workflow, report, receipts } = prepareReplay(
    trainingResponse.parse(saved),
  );
  assert.deepEqual(report, saved.report);
  for (const change of [
    x => x.report.controls.supplier_bank_paise="0",
    x => x.report.controls.dock_sort_drift="1",
    x => x.report.controls.bank_matches=0,
    x => x.workflow.events.find(e=>e.kind==="PLACE").ordinal=1,
    x => x.workflow.events.find(e=>e.kind==="CARTON").lines[0].staged--,
    x => x.workflow.events.find(e=>e.kind==="DOCK_REVIEW").actor="buyer",
    x => x.report.reference="another",
    x => x.workflow.events.find(e=>e.kind==="ACK").reference="IN-another",
    x => x.workflow.events.find(e=>e.kind==="SEND").destination="RV",
    x => x.report.steps[3].ready++,
    x => x.report.steps[3].at = x.report.steps[4].at,
    x => x.report.controls.bank_reconciled = false,
    x => x.report.bank.entryPaise++,
    x => x.report.controls.returned_before_receipt = "0",
    x => x.report.controls.physical.toPlace = 1,
    x => x.report.bank.reviewer = x.report.bank.importer,
    x => x.report.bank.approver = x.report.bank.proposer,
    x => x.report.bank.reviewed = "2035-01-01T12:00:00Z",
    x => {
      const check = x.workflow.events.find(e => e.kind === "INSPECT");
      check.actor = x.workflow.events.find(e => e.kind === "PACK" && e.bagId === check.bagId).actor;
    },
    x => x.workflow.events.find(e => e.kind === "BATCH").passed = false,
    x => x.workflow.events.find(e => e.kind === "BATCH").quantity--,
    x => x.workflow.events.find(e => e.kind === "BATCH").actor="lvbench",
    x => x.workflow.events.find(e => e.kind === "PACK").at="2026-12-26T13:09:31.925Z",
    x => x.workflow.events.find(e => e.kind === "DISPATCH").expectedAt="2025-12-26T13:09:31.925Z",
    x => x.workflow.events.find(e => e.kind === "RECEIVE").receipt="ACK-OTHER",
    x => x.workflow.events.find(e => e.kind === "RECEIVE").seal="NB27-OTHER",
    x => x.workflow.events.find(e => e.kind === "INSPECT").passed = false,
    x => x.workflow.events.find(e => e.kind === "PACK").bagId = "unrelated",
    x => x.workflow.events[1].id = x.workflow.events[0].id,
  ]) {
    const copy = structuredClone(saved);
    change(copy);
    assert.throws(() => prepareReplay(copy), /training records/);
  }
  const events = timeline(workflow);
  assert.equal(new Set(events.map((e) => e.id)).size, 497);
  for (const s of report.steps) {
    const { total: t, open } = project(
      workflow.plans,
      workflow.bins,
      events.slice(0, s.count),
    );
    assert.deepEqual(
      [
        t.cartons,
        t.books,
        t.assigned,
        t.sorted,
        t.packed,
        t.sent,
        t.received,
        t.matched,
        open.size,
        t.review,
      ],
      [
        s.cartons,
        s.books,
        s.placed,
        s.ready,
        s.packed,
        s.sent,
        s.ack,
        s.matched,
        s.open,
        s.exceptions,
      ],
      s.tag,
    );
  }
  const csv =
    "\uFEFF" +
    [receiptColumns, ...receipts.map(receiptCells)]
      .map((row) => row.map((cell) => JSON.stringify(cell)).join(","))
      .join("\r\n") +
    "\r\n";
  const hash = (x) => createHash("sha256").update(x).digest("hex");
  assert.equal(
    hash(csv),
    "05b7c0a4ac1449f6fcd285ef695d888e5a0b963ff0eb149504c7298c1b4495d9",
  );
  assert.equal(
    hash(JSON.stringify(saved.report, null, 2)),
    "8a56eab6b6c850c6ebcd1fe173dbdd2e6c251b3688193442fff1138910885069",
  );
  assert.deepEqual(
    report.totals.map((g) => g.matched),
    [40, 25, 30, 20],
  );
  assert.equal(report.controls.ok, true);
  assert.equal(report.controls.bank_reconciled, true);
  assert.equal(report.controls.purchase_payable, "0");
  assert.equal(report.controls.inventory_value, "4370000");
  assert.equal(
    report.controls.inventory_ledger,
    report.controls.inventory_value,
  );
  for (const edit of [
    (e) => {
      e.seal = null;
    },
    (e) => {
      e.bagId = "wrong-bag";
    },
    (e) => {
      e.destination = "other-school";
    },
    (e) => {
      e.reference = "wrong-dispatch";
    },
    (e) => {
      e.receipt = receipts[0].receipt.receipt;
    },
  ]) {
    const copy = structuredClone(saved);
    edit(copy.workflow.events.at(-1));
    assert.throws(() => prepareReplay(copy), /training records/);
  }
});
import { responses } from "../packages/contracts/responses.ts";
test("OpenAPI request examples and generated screen register match all operations", () => {
  const raw = readFileSync("packages/contracts/openapi.yaml");
  assert.equal(fingerprint, createHash("sha256").update(raw).digest("hex"));
  const spec = JSON.parse(raw);
  const screens = readFileSync("docs/frontend/screens.csv", "utf8")
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((r) => r.split(","));
  for (const [name, [group, path, roles, schema]] of Object.entries(routes)) {
    const method = schema ? "post" : "get",
      op = spec.paths["/" + path][method];
    assert.equal(op.operationId, name);
    const json=op.responses[200].content["application/json"];
    const header = key => op.parameters.find(p=>p.in==="header" && p.name===key);
    assert.equal(header("X-Request-ID").required, Boolean(schema));
    if(schema)assert.equal(header("Idempotency-Key").schema.pattern,"^(?!\\.{1,2}$)[a-zA-Z0-9_.-]{1,100}$");
    if(routes[name][4])assert.equal(header("If-Match").schema.pattern,"^[1-9][0-9]*$");
    for (const reply of Object.values(op.responses))
      assert.equal(reply.headers["X-Request-ID"].$ref,"#/components/headers/RequestId");
    if(name==="queue")assert.deepEqual(op.parameters.filter(p=>p.in==="query").map(p=>p.name),["scope","q","grade","page"]);
    if(json){
      assert.ok(responses[name],name);
      assert.ok(json.schema.required.includes("requestId") && json.schema.required.includes("serverTime"));
      if(json.example){
        const {requestId,serverTime,...payload}=json.example;
        assert.ok(requestId && Number.isFinite(Date.parse(serverTime)));
        responses[name].parse(payload);
      }
      assert.ok(Object.keys(json.schema.properties).some(key=>!["requestId","serverTime"].includes(key)),name);
    }
    if (schema)
      schema.parse(op.requestBody.content["application/json"].example);
    assert.ok(
      screens.some((r) =>
        [group, name, method, path, roles, spec.info.version].every(
          (x, i) => x === r[i],
        ),
      ),
      name,
    );
  }
});
test("generated and runtime validation agree on recoverable IDs and positive amounts", () => {
  const spec = JSON.parse(readFileSync("packages/contracts/openapi.yaml","utf8"));
  const sample = name => spec.paths["/"+routes[name][1]].post.requestBody.content["application/json"];
  for (const name of ["seal","quote","holdCart","checkout"]) {
    const key = name === "seal" ? "bagId" : "saleIntentId";
    const {schema,example} = sample(name);
    for(const value of [".","..","...","A.B"]) {
      const valid = value.length > 2;
      for (const variant of schema.anyOf ?? [schema])
        assert.equal(new RegExp(variant.properties[key].pattern).test(value),valid);
      assert.equal(routes[name][3].safeParse({...example,[key]:value}).success,valid);
    }
  }
  for (const name of ["matchInvoice","proposeCorrection","collection"]) {
    const {schema,example} = sample(name);
    const key = name === "collection" ? "amountPaise" : "unitPaise";
    for (const variant of schema.anyOf ?? [schema]) {
      const fields = variant.properties;
      assert.equal((fields.lines?.items.properties ?? fields)[key].exclusiveMinimum,0);
      const body = structuredClone(example);
      if (fields.lines && !body.lines) {
        body.lines = [{skuId:"BK1",quantity:body.quantity,unitPaise:body.unitPaise}];
        delete body.quantity;
        delete body.unitPaise;
      }
      routes[name][3].parse(body);
      (body.lines?.[0] ?? body)[key] = 0;
      assert.equal(routes[name][3].safeParse(body).success,false);
    }
  }
  const {schema,example} = sample("payGuestRefund");
  const recipientCode = "ABCDEF123456";
  assert.match(recipientCode,new RegExp(schema.properties.recipientCode.pattern));
  routes.payGuestRefund[3].parse({...example,recipientCode});
});
test("critical response schemas reject missing billing and custody evidence",()=>{
  assert.equal(responses.login.safeParse({token:"only"}).success,false);
  assert.equal(responses.invoice.safeParse({invoiceId:"only"}).success,false);
  assert.equal(responses.offlineReview.safeParse({items:[]}).success,false);
  assert.equal(responses.guestSession.safeParse({role:"GUEST"}).success,false);
});
test("mock first-sale responses are validated and invalid checkout is refused", async () => {
  const server = mock();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const base = "http://127.0.0.1:" + server.address().port;
    const api = JSON.parse(readFileSync("packages/contracts/openapi.yaml"));
    for (const op of [
      "me",
      "openShift",
      "products",
      "availability",
      "quote",
      "checkout",
    ]) {
      const body =
        api.paths["/" + routes[op][1]].post?.requestBody.content[
          "application/json"
        ].example;
      const r = await call(op, { base, body, version: 1 });
      responses[op].parse(r);
    }
    await assert.rejects(call("checkout", { base, body: {} }), { status: 422 });
    responses.invoice.parse(await call("invoice", {base,id:"INV1"}));
    assert.equal((await fetch(base+"/invoices/INV1")).status,404);
    const large = JSON.stringify({userId:"cashier",password:"क".repeat(6000)});
    assert.equal((await fetch(base+"/api/v1/sessions",{method:"POST",body:large})).status,413);
  } finally {
    server.close();
  }
});
import { restartLedger, prepareCash, acknowledge, startReturn, refreshAllocation } from "../packages/offline.ts";
test("offline ledger rejects stale allocation and mismatched acknowledgements", () => {
  const grant = {
    id: "G1", deviceId: "D1", shiftId: "S1", locationId: "A", title: "Maths",
    skuId: "BK2", pricePaise: 50000, issuedAt: "2030-01-01T00:00:00.000Z",
    expiresAt: "2030-01-01T02:00:00.000Z", state: "OPEN", quantity: 3,
    remaining: 3, nextSequence: 1,
  };
  const t = Date.parse("2030-01-01T00:30:00.000Z"), book = { grant, pending: [] };
  const first = prepareCash(book, 2, 100000, t, "I1");
  assert.equal(first.grant.remaining, 1);
  assert.throws(()=>startReturn(first,1,"K1"));
  assert.throws(()=>startReturn(book,2,"K1"));
  const soldOut={grant:{...grant,remaining:0,nextSequence:4},pending:[]};
  const returning=startReturn(soldOut,0,"K1");
  assert.equal(startReturn(returning,0,"K2").closing,"K1");
  assert.equal(refreshAllocation(returning,null).grant.state,"CLOSED");
  assert.equal(refreshAllocation(first,null).grant.state,"QUARANTINED");
  assert.equal(refreshAllocation(first,grant).grant.remaining,1);
  assert.equal(refreshAllocation(first,{...grant,id:"G2"}).pending.length,1);
  assert.throws(()=>prepareCash(startReturn(book,3,"R"),1,50000,t,"I2"));
  assert.equal(first.grant.nextSequence, 2);
  assert.equal(first.pending[0].totalPaise, 100000);
  assert.throws(() => prepareCash(first, 2, 100000, t + 1000, "I2"));
  assert.throws(() => prepareCash(first, 1, 1000, t + 1000, "I2"));
  assert.throws(() => prepareCash(first, 1, 50000, t - 1000, "I2"));
  assert.throws(() => prepareCash(first, 1, 50000, Date.parse(grant.expiresAt), "I2"));
  assert.throws(() => prepareCash({ ...first, closing: "CLOSED" }, 1, 50000, t + 1000, "I2"));
  const second = prepareCash(first, 1, 50000, t + 1000, "I2");
  assert.equal(second.grant.remaining, 0);
  assert.equal(second.grant.nextSequence, 3);
  assert.throws(() => prepareCash(second, 1, 50000, t + 2000, "I3"));
  assert.equal(acknowledge(first, { commandId: "I1", offlineNumber: "G1-1", totalPaise: 100000, paymentStatus: "PAID" }).pending.length, 0);
  for (const bad of [
    { commandId: "X", offlineNumber: "G1-1", totalPaise: 100000, paymentStatus: "PAID" },
    { commandId: "I1", offlineNumber: "G1-2", totalPaise: 100000, paymentStatus: "PAID" },
    { commandId: "I1", offlineNumber: "G1-1", totalPaise: 1, paymentStatus: "PAID" },
    { commandId: "I1", offlineNumber: "G1-1", totalPaise: 100000, paymentStatus: "PENDING" },
  ]) assert.throws(() => acknowledge(first, bad));
});
import { priceCounter, priceSet, returnValue } from "../packages/discount.ts";
test("pickup cancellation requires a reason and versioned request", () => {
  assert.equal(routes.cancelPickup[4], true);
  assert.ok(
    routes.requestCancellation[3].safeParse({ reason: "Customer cancelled" }).success,
  );
  assert.equal(routes.requestCancellation[3].safeParse({ reason: "x" }).success, false);
  assert.equal(routes.cancelPickup[3].safeParse({reason:"Not approved"}).success,false);
  assert.equal(routes.decideCancellation[2],"ADMIN");
  assert.equal(
    routes.cancelPickup[3].safeParse({
      reason: "Customer cancelled",
      pickupVersion: 1,
    }).success,
    false,
  );
});
test("counter discount rounds half up, stays deterministic and respects minimum", () => {
  const make = () => [
    { skuId: "B", quantity: 1, pricePaise: 10100, disposition: "HAND_OVER" },
    { skuId: "A", quantity: 1, pricePaise: 10100, disposition: "HAND_OVER" },
  ];
  const lines = make();
  const result = priceCounter(lines, {
    id: "R1",
    kind: "PERCENT",
    value: 500,
    minimumPaise: 0,
  });
  assert.equal(result.discountPaise, 1010);
  assert.deepEqual(
    lines.map((i) => i.discountPaise),
    [505, 505],
  );
  assert.equal(result.netPaise, 19190);
  assert.equal(
    lines.reduce(
      (s, i) => s + i.pricePaise * i.quantity - returnValue([i], 0, i.quantity),
      0,
    ),
    result.discountPaise,
  );
  const odd = [
    { skuId: "C", quantity: 3, pricePaise: 101, disposition: "HAND_OVER" },
  ];
  const oddResult = priceCounter(odd, {
    id: "R2",
    kind: "PERCENT",
    value: 500,
    minimumPaise: 0,
  });
  assert.equal(oddResult.discountPaise, 15);
  assert.equal(odd[0].netPaise, 288);
  const below = make();
  const skipped = priceCounter(below, {
    id: "R3",
    kind: "AMOUNT",
    value: 500,
    minimumPaise: 30000,
  });
  assert.equal(skipped.eligible, false);
  assert.equal(skipped.discountPaise, 0);
  assert.deepEqual(
    below.map((i) => [i.discountPaise, i.netPaise]),
    [
      [0, 10100],
      [0, 10100],
    ],
  );
  const fixed = [
    { skuId: "A", quantity: 1, pricePaise: 10000, disposition: "HAND_OVER" },
    { skuId: "B", quantity: 1, pricePaise: 20000, disposition: "HAND_OVER" },
    { skuId: "X", quantity: 1, pricePaise: 5000, disposition: "EXCLUDE" },
  ];
  const fixedResult = priceCounter(fixed, {
    id: "R4",
    kind: "AMOUNT",
    value: 14000,
    minimumPaise: 0,
  });
  assert.equal(fixedResult.discountPaise, 14000);
  assert.equal(fixedResult.netPaise, 16000);
  assert.deepEqual(
    fixed.map((i) => [i.skuId, i.discountPaise, i.netPaise]),
    [
      ["A", 4667, 5333],
      ["B", 9333, 10667],
      ["X", undefined, undefined],
    ],
  );
  const capped = [
    { skuId: "C", quantity: 3, pricePaise: 100, disposition: "HAND_OVER" },
  ];
  const cappedResult = priceCounter(capped, {
    id: "R5",
    kind: "AMOUNT",
    value: 500,
    minimumPaise: 0,
  });
  assert.equal(cappedResult.discountPaise, 297);
  assert.equal(capped[0].discountPaise, 297);
  assert.equal(capped[0].netPaise, 3);
  assert.deepEqual(
    [0, 1, 2].map((n) => returnValue(capped, n, 1)),
    [1, 1, 1],
  );
  const small = [
    { skuId: "A", quantity: 1, pricePaise: 99, disposition: "HAND_OVER" },
    { skuId: "B", quantity: 1, pricePaise: 1, disposition: "HAND_OVER" },
  ];
  const smallResult = priceCounter(small, {
    id: "R6",
    kind: "AMOUNT",
    value: 100,
    minimumPaise: 0,
  });
  assert.equal(smallResult.discountPaise, 98);
  assert.deepEqual(
    small.map((i) => [i.discountPaise, i.netPaise]),
    [
      [98, 1],
      [0, 1],
    ],
  );
});
test("a capped line redistributes only excess paise, including on a repeated quote", () => {
  const lines = [
    {skuId:"A",quantity:100,pricePaise:2},
    {skuId:"B",quantity:1,pricePaise:10000},
  ];
  const rule = {id:"fixed",kind:"AMOUNT",value:6000,minimumPaise:0};
  for (let i=0; i<2; i++) {
    const quote = priceCounter(lines, rule);
    assert.equal(quote.discountPaise, 6000);
    assert.equal(quote.netPaise, 4200);
    assert.deepEqual(lines.map(x=>x.discountPaise), [100,5900]);
  }
  for (let price=1; price<=9; price++) {
    for (let value=0; value<=1400; value+=7) {
      const items = [{skuId:"X",quantity:101,pricePaise:price},
        {skuId:"B",quantity:17,pricePaise:3},{skuId:"A",quantity:2,pricePaise:160}];
      const total = items.reduce((s,i)=>s+i.quantity*i.pricePaise,0);
      const quote = priceCounter(items,{...rule,value});
      assert.equal(quote.discountPaise, Math.min(value,total-120));
      assert.ok(items.every(i=>i.netPaise>=i.quantity));
      assert.equal(items.reduce((s,i)=>s+returnValue([i],0,i.quantity),0),total-quote.discountPaise);
    }
  }
});
test("residual paise stay deterministic and partial returns sum to line net", () => {
  const lines = ["B", "A"].map((skuId) => ({
    skuId,
    quantity: 3,
    pricePaise: 101,
    disposition: "HAND_OVER",
  }));
  assert.equal(priceSet(lines, 5000).discountPaise, 303);
  assert.deepEqual(
    lines.map((i) => i.discountPaise),
    [151, 152],
  );
  assert.equal(
    [0, 1, 2, 3, 4, 5].reduce((s, n) => s + returnValue(lines, n, 1), 0),
    303,
  );
  assert.equal(returnValue(lines, 0, 6), 303);
});

test("cold restart binds identity, device, origin, shift, clock and durable sequence without resetting receipts",()=>{
 const now=Date.parse("2030-02-01T01:00:00Z");
 const g={id:"G",deviceId:"D",shiftId:"S",locationId:"A",state:"OPEN",quantity:3,remaining:3,nextSequence:1,
  pricePaise:100,issuedAt:"2030-02-01T00:00:00Z",expiresAt:"2030-02-01T02:00:00Z"};
 const b=JSON.parse(JSON.stringify(prepareCash({grant:g,pending:[]},1,100,now,"sale")));
 const ticket={userId:"operator",base:"origin",deviceId:"D",grantId:"G",locationId:"A",shiftId:"S",expiresAt:g.expiresAt};
 const cursor={id:"G",sequence:2,time:now};
 const resume=(x={},book=b,c=cursor,t=now)=>restartLedger({...ticket,...x},"origin","operator",book,c,t);
 const resumed=resume();
 assert.equal(prepareCash(resumed,1,100,now+1,"sale2").pending[1].sequence,2);
 for(const k of Object.keys(ticket))assert.throws(()=>resume({[k]:"different"}));
 assert.throws(()=>resume({},b,{...cursor,sequence:3}));
 assert.throws(()=>resume({},b,cursor,now-1));
 assert.throws(()=>resume({},{...b,pending:[{...b.pending[0],sequence:9}]}));
 for(const blocked of [resume({},b,cursor,now+3600000),resume({},{...b,closing:"return"}),resume({},{...b,grant:{...b.grant,state:"QUARANTINED"}})]){
   assert.deepEqual(blocked.pending,b.pending);
   const checked=refreshAllocation(blocked,g);
   assert.equal(checked.grant.state,"OPEN");
   assert.deepEqual(checked.pending,b.pending);
   assert.throws(()=>prepareCash(checked,1,100,now+3600000,"expired"));
   assert.equal(refreshAllocation(blocked,{...g,state:"QUARANTINED"}).grant.state,"QUARANTINED");
   assert.throws(()=>prepareCash(blocked,1,100,now,"x"));
 }
});

import { orderStatement } from "../apps/api/orderStatement.ts";
test("school invoice tracks 700 paid, 500 issued and 200 pending or returned",()=>{
 const items=[{skuId:"M",quantity:1,pricePaise:50000,released:true},{skuId:"N",quantity:2,pricePaise:10000}];
 const open=orderStatement(items,"PART_RELEASED",70000,0);
 assert.deepEqual(open.lines[1],{sku:"N",issued:0,pending:2,cancelled:0});
 assert.equal(open.collected,50000);
 assert.equal(open.awaiting,20000);
 const refunded=orderStatement(items,"REFUNDED",70000,20000);
 assert.equal(refunded.awaiting,0);
 assert.equal(refunded.refunded,20000);
 assert.throws(()=>orderStatement(items,"CLOSED",70000,0));
 assert.throws(()=>orderStatement(items,"FUNDED",70000,0));
 assert.throws(()=>orderStatement([{...items[1],refundedQuantity:3}],"REFUNDED",20000,20000));
 assert.throws(()=>orderStatement([{...items[1],quantity:"2"}],"FUNDED",20000,0));
 const partial=orderStatement([{...items[1],refundedQuantity:1}],"FUNDED",20000,10000);
 assert.deepEqual(partial.lines,[{sku:"N",issued:0,pending:1,cancelled:1}]);
 const mixed=[items[0],{...items[1],issuedQuantity:1,refundedQuantity:1}];
 assert.equal(orderStatement(mixed,"CLOSED",70000,10000).collected,60000);
 assert.throws(()=>orderStatement(mixed,"CLOSED",70000,0));
 assert.throws(()=>orderStatement([{...items[0],issuedQuantity:2}],"CLOSED",50000,0));
});

test("generated client refuses ambiguous paths, redirects and invalid document responses",async t=>{
  let reply;
  const request=t.mock.method(globalThis,"fetch",async (url, options)=>{
    assert.equal(options.redirect,"error");
    return reply;
  });
  for(const id of [undefined,"",".",".."]) await assert.rejects(call("invoice",{id}),{status:422});
  assert.equal(request.mock.calls.length,0);
  for(const [body,status,media] of [["html",200,"text/html"],["fragment",206,"application/pdf"],["",200,"application/pdf"]]){
    reply=new Response(body,{status,headers:{"Content-Type":media}});
    await assert.rejects(call("pdf",{id:"R"}),/document response/);
  }
  const newId=()=>"req";
  for(const [body,status,media] of [[null,200,"application/json"],[[],200,"application/json"],[{},200,"application/json"],[{requestId:"other"},200,"application/json"],[{requestId:"req"},206,"application/json"],[{requestId:"req"},200,"text/plain"],[{requestId:"other",code:"DENIED"},403,"application/json"]]){
    reply=new Response(JSON.stringify(body),{status,headers:{"Content-Type":media}});
    await assert.rejects(call("checkout",{newId}),/Unexpected API response/);
  }
  reply=Response.json({requestId:"req",confirmed:true});
  assert.equal((await call("checkout",{newId})).confirmed,true);
  reply=new Response("other report",{headers:{"Content-Type":"application/pdf","X-Request-ID":"other"}});
  await assert.rejects(call("pdf",{id:"R",newId}),/document response/);
  reply=new Response("report",{headers:{"Content-Type":"application/pdf; charset=binary","X-Request-ID":"req"}});
  assert.equal(await (await call("pdf",{id:"R",newId})).text(),"report");
  reply=Response.json({code:"FORBIDDEN",message:"Forbidden",retryable:false,requestId:"req"},{status:403});
  await assert.rejects(call("pdf",{id:"R",newId}),{status:403,code:"FORBIDDEN"});
});

test("only a complete JSON error can identify a checkout refusal", async t => {
  const newId = () => "request";
  const refusal = {code:"QUOTE_EXPIRED", message:"Expired", retryable:false, requestId:newId()};
  let reply;
  t.mock.method(globalThis, "fetch", async () => reply);
  for (const [patch, media = "application/json"] of [
    [{}, "text/plain"], [{code:42}], [{message:undefined}],
    [{retryable:undefined}], [{retryable:"false"}], [{fieldErrors:{}}],
  ]) {
    reply = new Response(JSON.stringify({...refusal,...patch}), {status:409, headers:{"Content-Type":media}});
    await assert.rejects(call("checkout",{newId}), error =>
      error.code === undefined && error.status === undefined && error.message === "Unexpected API response");
  }
  reply = Response.json({...refusal, status:200, name:"spoofed"}, {status:409});
  await assert.rejects(call("checkout",{newId}), {...refusal, status:409, name:"Error"});
});
