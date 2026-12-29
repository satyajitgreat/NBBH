import { countedDrawer } from "../scripts/count-fixture.mjs";
import Excel from "exceljs";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import pg from "pg";
import { sql } from "../dist/apps/api/core.js";
import { schoolProfit } from "../dist/apps/api/profit.js";
import { target } from "../database/target.mjs";
import { call } from "../packages/api-client/index.ts";
if (process.env.APP_ENV !== "test") throw Error("Only synthetic schools");
const base = "http://127.0.0.1:" + (process.env.PORT || 4100);
const db = new pg.Client(target().config);
await db.connect();
after(() => db.end());
const users = JSON.parse(readFileSync(".local/test/users.json", "utf8"));
async function login(userId) {
  const { token } = userId
    ? await call("login", { base, body: { userId, password: users[userId] } })
    : await call("guestSession", { base });
  return (op, body = {}, row = {}, key = randomUUID()) =>
    call(op, { base, token, body, id: row.id, version: row.version, key });
}
const [admin, other, warehouse, family] = await Promise.all(
  ["admin", "controller", "warehouse", null].map(login),
);
const reason = "Verified training agreement",
  checked = true;
const terms = {
  code: "BHS-5",
  name: "বিদ্যা   ভবন",
  commissionBps: 525,
  expensePaise: 1250,
  reason,
  checked,
};
const review = { approve: true, reason, checked };
const deny = (action, code) => assert.rejects(action, { code });
const invite = {
  userId: "teacher5",
  email: "teacher5@example.invalid",
  locationId: terms.code,
  role: "PACKER",
};

test("Separate reviewers, request races, reused locations and cancelled invitations", async () => {
  await deny(warehouse("schoolSetup"), "FORBIDDEN");
  await deny(family("proposeSchool", terms), "FORBIDDEN");
  await deny(
    admin("proposeSchool", { ...terms, code: "WAREHOUSE" }),
    "RESERVED_LOCATION",
  );
  await assert.rejects(
    admin("proposeSchool", { ...terms, commissionBps: 10001 }),
    { status: 422 },
  );
  await deny(
    admin("proposeSchool", { ...terms, name: "school a" }),
    "DUPLICATE_SCHOOL",
  );
  const cancelled = await admin("inviteStaff", invite);
  await deny(admin("proposeSchool", terms), "LOCATION_IN_USE");
  await admin("manageStaff", { action: "REVOKE", reason }, cancelled);
  await deny(
    admin("manageStaff", { action: "RESEND", reason }, cancelled),
    "INVITATION_REVOKED",
  );
  const attempts = await Promise.allSettled(
    [admin, other].map((u) => u("proposeSchool", terms)),
  );
  assert.equal(attempts.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(
    attempts.find((r) => r.status === "rejected").reason.code,
    "DUPLICATE_SCHOOL",
  );
  const pending = (await admin("schoolSetup")).requests.find(
    (r) => r.code === terms.code,
  );
  const actor = pending.proposer === "admin" ? admin : other;
  await deny(actor("decideSchool", review, pending), "INDEPENDENT_REVIEW");
  await deny(admin("inviteStaff", invite), "SCHOOL_REVIEW_PENDING");
  assert.equal(
    (await actor("decideSchool", { ...review, approve: false }, pending))
      .status,
    "WITHDRAWN",
  );
  const resubmit = await admin("proposeSchool", terms);
  assert.equal(
    (await other("decideSchool", { ...review, approve: false }, resubmit))
      .status,
    "DECLINED",
  );
});

test("School bulk preparation stays available during intake pauses, staffing losses and final pickup", async () => {
  const key = randomUUID(),
    school = terms.code;
  const proposed = await admin("proposeSchool", terms, {}, key);
  assert.equal((await admin("proposeSchool", terms, {}, key)).id, proposed.id);
  const asOf = (await db.query("select clock_timestamp() as cutoff")).rows[0].cutoff.toISOString();
  const approve = await other("decideSchool", review, {...proposed,id:proposed.id.toUpperCase()});
  assert.equal(approve.id, proposed.id);
  assert.equal(approve.status, "APPROVED");
  await db.query("begin");
  try {
    const prior = await schoolProfit(sql(db), { asOf }, false);
    assert.ok(prior.schools.includes("A"));
    assert.ok(!prior.schools.includes(school));
    assert.ok(!prior.unlinked.includes(school));
    await deny(schoolProfit(sql(db), { asOf, location: school }, false), "UNKNOWN_SCHOOL");
  } finally {
    await db.query("rollback");
  }
  assert.ok((await admin("schoolProfit")).schools.includes(school));
  await deny(other("decideSchool", review, proposed), "ALREADY_REVIEWED");
  await deny(
    admin("inviteStaff", { ...invite, locationId: school.toLowerCase() }),
    "USE_EXACT_SCHOOL_CODE",
  );
  await deny(
    admin("proposeSchool", { ...terms, code: "DIFFERENT", name: "বিদ্যা ভবন" }),
    "DUPLICATE_SCHOOL",
  );
  const setup = async () =>
    (await admin("schoolSetup")).schools.find((r) => r.id === school);
  const publicName = async () =>
    (await family("events")).items.find((r) => r.id === school)?.name;
  const lists = async () =>
    (await family("catalogue", {}, { id: school })).items;
  const open = (active, row) => admin("eventSwitch", { active, reason }, row);
  const initial = await setup();
  assert.equal(initial.active, false);
  assert.deepEqual(initial.missing, ["REVIEWER", "CASHIER", "PACKER"]);
  assert.equal(await publicName(), undefined);
  await deny(open(true, initial), "SCHOOL_NOT_READY");
  assert.ok((await admin("schoolRoutes")).schools.some((r) => r.id === school));
  const route = await admin("proposeSchoolRoute", {
    school,
    previous: null,
    destinations: ["shop"],
    checked,
    reason,
  });
  await other("decideSchoolRoute", review, route);
  const list = await admin("proposeRecipe", {
    eventId: school,
    previous: null,
    academicYear: "2026-27",
    classLabel: "5",
    section: null,
    language2: "Bengali",
    language3: null,
    kind: "COMBINED",
    reason,
    items: ["BK3", "BK4"].map((skuId) => ({
      skuId,
      quantity: 1,
      edition: "2026",
      optional: false,
    })),
  });
  await other("decideRecipe", { approve: true, reason }, list);
  const dock = async () =>
    (await admin("dockDesk", {}, { id: "warehouse" })).recipes.some(
      (x) => x.id === list.id,
    );
  assert.equal(await dock(), true);
  await admin(
    "addBin",
    { label: "BHS-05", recipeId: list.id, sets: 2, due: "2031-01-01" },
    { id: "warehouse" },
  );
  assert.deepEqual(await lists(), []);
  await deny(family("draft", { eventId: school }), "EVENT_CLOSED");
  await deny(open(true, initial), "SCHOOL_NOT_READY");
  async function create(role) {
    const uid = school + "-" + role;
    users[uid] = randomBytes(18).toString("hex");
    await db.query(
      "insert into users(uid,role,loc,device,password) values($1,$2,$3,$4,$5)",
      [
        uid,
        role,
        school,
        uid + "-device",
        scryptSync(users[uid], uid, 32).toString("hex"),
      ],
    );
    return login(uid);
  }
  const cash = await create("CASHIER"),
    reviewer = await create("REVIEWER"),
    packer = await create("PACKER");
  await create("WAREHOUSE");
  const ready = await setup();
  assert.deepEqual(
    [ready.lists, ready.missing, ready.packing, ready.receiving],
    [1, [], true, ["shop"]],
  );
  assert.equal(await publicName(), undefined);
  const opened = await open(true, ready);
  await deny(open(false, ready), "STALE_VERSION");
  assert.equal(await publicName(), "বিদ্যা ভবন");
  assert.equal((await lists())[0].recipeId, list.id);
  const draft = await family("draft", { eventId: school });
  const staffing = (active) =>
    db.query("update users set active=$2 where loc=$1 and role='PACKER'", [
      school,
      active,
    ]);
  await staffing(false);
  assert.equal(await publicName(), undefined);
  assert.deepEqual(await lists(), []);
  const quote = () =>
    family("estimate", { recipeId: list.id, exclude: [] }, draft);
  await deny(quote(), "EVENT_CLOSED");
  await staffing(true);
  for (const sku of ["BK3", "BK4"]) {
    await db.query("insert into stock values($1,$2,1,0)", [school, sku]);
    await db.query(
      "insert into moves(loc,sku,units,held,source) values($1,$2,1,0,'opening')",
      [school, sku],
    );
  }
  await db.query(
    "insert into journal(loc,source,debit,credit,amount) values($1,'opening:BHS-5','Inventory','Opening',39000)",
    [school],
  );
  const estimate = await quote();
  const submitted = await family(
    "submit",
    { quoteId: estimate.quoteId },
    estimate,
  );
  const claimed = await reviewer("claim", {}, submitted);
  const approved = await reviewer("approve", {}, claimed);
  const tender = await family("tender", {}, approved);
  await cash("openShift", {
    deviceId: (await cash("me")).deviceId,
    locationId: school,
    openingCashPaise: 0,
  });
  const paid = await cash("cash", { amountPaise: tender.totalPaise }, tender);
  await open(false, opened);
  assert.equal(await publicName(), undefined);
  assert.equal(await dock(), true);
  const packed = await packer(
    "pack",
    { books: true, notebooks: true, stationery: true },
    paid,
  );
  let result = packed;
  for (const sku of ["BK3", "BK4"]) {
    const proof = await family("proof", {}, result);
    result = await packer(
      "handover",
      { proof: proof.proof, skuIds: [sku] },
      proof,
    );
  }
  assert.equal(result.state, "CLOSED");
  await cash(
    "closeShift",
    countedDrawer(tender.totalPaise),
    { id: (await cash("me")).activeShiftId, version: 1 },
  );
  const entries = await db.query(
    "select debit,amount::int from journal where loc=$1 and credit='Accrued' order by debit",
    [school],
  );
  assert.deepEqual(entries.rows, [
    { debit: "Commission", amount: 1575 },
    { debit: "Expense", amount: 1250 },
  ]);
  await assert.rejects(
    db.query("update school_proposals set expense=0 where id=$1", [
      proposed.id,
    ]),
  );
});

test("Profit reports reject ambiguous years and preserve large paise totals", async () => {
  for (const year of ["2.026e3", "0x7ea", "02026", " 2026", ["2026"]])
    await assert.rejects(schoolProfit(sql(db), {year}, false), {name:"ZodError"});
  await db.query("begin");
  try {
    const query={location:"LIMIT"};
    await db.query("insert into events values('LIMIT','Precision fixture',false,0,0)");
    await db.query("insert into journal(loc,source,debit,credit,amount) values('LIMIT','LIMIT-SALE','Cash','Sales',9007199254740991)");
    const report = await schoolProfit(sql(db),query,false);
    assert.equal(report.items.at(-1).sales,Number.MAX_SAFE_INTEGER);
    const result = await schoolProfit(sql(db),query,true);
    const book = new Excel.Workbook();
    await book.xlsx.load(await result.xlsx.writeBuffer());
    assert.equal(book.getWorksheet("Provisional margins").getCell("B2").value,"9007199254740991");
    assert.equal(book.getWorksheet("Journal detail").getCell("I2").value,"9007199254740991");
    await db.query("insert into journal(loc,source,debit,credit,amount) values('LIMIT','LIMIT-EXCESS','Cash','Sales',1)");
    for (const excel of [false,true])
      await assert.rejects(schoolProfit(sql(db),query,excel),{code:"REPORT_VALUE_LIMIT"});
  } finally {
    await db.query("rollback");
  }
});

test("An event called TOTAL stays distinct from the combined margins row", async () => {
  await db.query("begin");
  try {
    await db.query("insert into events values('TOTAL','Training event',false,0,0)");
    await db.query("insert into journal(loc,source,debit,credit,amount) values('TOTAL','training','Expense','Accrued',321)");
    const query = { location: "TOTAL" };
    const report = await schoolProfit(sql(db), query, false);
    assert.deepEqual(report.items.map(x => x.loc), ["TOTAL", "TOTAL (all events)"]);
    assert.deepEqual(report.items.map(x => x.estimated), [321, 321]);
    const book = await schoolProfit(sql(db), query, true);
    const margins = book.getWorksheet("Provisional margins");
    assert.equal(margins.getCell("A2").value, "TOTAL");
    assert.equal(margins.getCell("A3").value, "TOTAL (all events)");
  } finally {
    await db.query("rollback");
  }
});
