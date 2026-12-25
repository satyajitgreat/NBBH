import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID as uuid } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { chromium } from "playwright-core";
import { target } from "../database/target.mjs";
import { call } from "../packages/api-client/index.ts";
import { project, timeline } from "../packages/workflow.ts";
import { verifyPacked, verifyDispatch } from "./openings.mjs";
if (process.env.APP_ENV !== "test") throw Error("Only synthetic test data");
const base = "http://127.0.0.1:" + (process.env.PORT || 4100);
const db = new pg.Client(target().config);
await db.connect();
after(() => db.end());
const users = JSON.parse(readFileSync(".local/test/users.json", "utf8"));
async function login(userId) {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  return (op, body = {}, row = {}, key = uuid()) =>
    call(op, { base, token, body, id: row.id, version: row.version, key });
}
const [admin, station, school, other, cash] = await Promise.all(
  ["admin", "bags", "warehouse", "buyer", "cashier"].map(login),
);
const deny = (p, code) => assert.rejects(p, { code });
const ids = [uuid(), uuid()];
for (const [i, recipe] of ["A-5-Hindi", "A-6-Hindi-French"].entries())
  await db.query(
    "insert into recipes(id,event,detail) select $1,event,detail||jsonb_build_object('recipeId',$1::text) from recipes where id=$2",
    [ids[i], recipe],
  );
const report = () => {
  const child = spawnSync(
    process.execPath,
    [fileURLToPath(new URL("../scripts/reconcile.mjs", import.meta.url))],
    { encoding: "utf8" },
  );
  if (child.error) throw child.error;
  assert.ok(child.stdout, child.stderr);
  return JSON.parse(child.stdout);
};
const before = report();
async function dispatch(bagId) {
  const { seal } = await verifyDispatch(admin, station, bagId, "shop");
  const payload = {
    bagId,
    destination: "shop",
    seal,
    reference: uuid(),
    expectedAt: new Date(Date.now() + 3600000).toISOString(),
    checked: true,
  };
  return { ...(await station("sendBag", payload)), seal };
}
const find = async (actor, id) =>
  (await actor("deliveryDesk")).cases.find((c) => c.id === id);
const ack = (t) => ({
  bagId: t.bagId,
  seal: t.seal,
  reference: uuid(),
  checked: true,
});
test("Returns preserve custody, permit one matched replacement and reconcile without acknowledging the rejected original", async () => {
  await deny(cash("deliveryDesk"), "FORBIDDEN");
  for (const kind of ["DAMAGED_SEAL", "MISSING_BOOKS", "WRONG_CLASS"]) {
    const recipeId = ids[0],
      expected = ids[Number(kind === "WRONG_CLASS")];
    const [bag] = (
      await station("bulkPack", {
        plans: [{ recipeId, quantity: 1 }],
        reason: "Return test",
        checked: true,
      })
    ).items;
    await verifyPacked(admin, bag.id);
    const t = await dispatch(bag.id);
    const full = bag.items.map(({ skuId, quantity }) => ({ skuId, quantity }));
    const counted = full.map((x, i) => ({
      ...x,
      quantity: kind === "MISSING_BOOKS" && !i ? 0 : x.quantity,
    }));
    const issue = {
      bagId: bag.id,
      kind,
      expected,
      reason: "Delivery inspection",
      observed: kind === "MISSING_BOOKS" ? counted : [],
      checked: true,
    };
    await deny(other("rejectDelivery", issue, t), "FORBIDDEN");
    await deny(
      school("rejectDelivery", { ...issue, bagId: uuid() }, t),
      "WRONG_SEAL",
    );
    await deny(
      school("rejectDelivery", { ...issue, expected: "B-6-Hindi-French" }, t),
      "INVALID_REPLACEMENT_CLASS",
    );
    if (kind === "MISSING_BOOKS")
      await deny(
        school("rejectDelivery", { ...issue, observed: full }, t),
        "NO_SHORTAGE",
      );
    const key = uuid();
    const first = await school("rejectDelivery", issue, t, key);
    assert.deepEqual(
      await school("rejectDelivery", issue, t, key).then(({ id, bagId }) => ({
        id,
        bagId,
      })),
      { id: t.id, bagId: first.bagId },
    );
    await deny(school("rejectDelivery", issue, t), "DELIVERY_REJECTED");
    await deny(school("receiveBag", ack(t), t), "DELIVERY_REJECTED");
    assert.ok(
      !(await school("schoolFulfilment")).shipments.some((s) => s.id === t.id),
    );
    assert.ok(!(await school("bagTransfers")).items.some((s) => s.id === t.id));
    assert.equal(await find(other, t.id), undefined);
    assert.equal((await find(admin, t.id)).received, null);
    const action = { recipeId: expected, checked: true };
    await deny(station("packReplacement", action, t), "RETURN_REQUIRED");
    const handback = {
      bagId: bag.id,
      counted,
      reference: uuid(),
      checked: true,
    };
    await deny(school("returnDelivery", handback, t), "FORBIDDEN");
    await deny(
      station("returnDelivery", { ...handback, counted: counted.slice(1) }, t),
      "COUNT_EVERY_LINE",
    );
    await station("returnDelivery", handback, t);
    await deny(station("returnDelivery", handback, t), "ALREADY_RETURNED");
    await deny(
      station("packReplacement", { ...action, recipeId: uuid() }, t),
      "INVALID_REPLACEMENT_CLASS",
    );
    const race = await Promise.allSettled([
      station("packReplacement", action, t),
      station("packReplacement", action, t),
    ]);
    assert.equal(
      race.filter((r) => r.status === "fulfilled").length,
      1,
      JSON.stringify(race),
    );
    const { bagId } = race.find((r) => r.status === "fulfilled").value;
    assert.notEqual(bagId, t.bagId);
    await verifyPacked(admin, bagId);
    await deny(
      station(
        "breakBag",
        { recipeId: null, checked: true, reason: "Wrong route" },
        { id: bagId },
      ),
      "WRONG_REPLACEMENT_ROUTE",
    );
    await deny(
      station("requestOpening", { bagId, destination: "warehouse" }),
      "WRONG_REPLACEMENT_ROUTE",
    );
    const next = await dispatch(bagId);
    assert.ok(
      !JSON.stringify(await school("deliveryDesk")).includes(next.seal),
    );
    const receipt = ack(next);
    await deny(
      school("receiveBag", receipt, next),
      "REPLACEMENT_COUNT_REQUIRED",
    );
    receipt.contentsChecked = true;
    await deny(
      school("receiveBag", { ...receipt, seal: uuid() }, next),
      "WRONG_SECURITY_SEAL",
    );
    await school("receiveBag", receipt, next);
    await deny(school("receiveBag", receipt, next), "ALREADY_RECEIVED");
    await deny(
      school("rejectDelivery", { ...issue, bagId }, next),
      "ALREADY_RECEIVED",
    );
    const final = await find(school, t.id);
    assert.equal(final.receipt, receipt.reference.toUpperCase());
    assert.equal(final.seal, next.seal);
    assert.equal(final.newBag, bagId);
    assert.equal(final.expected, expected);
    assert.equal(
      (
        await db.query("select * from sealed_receipts where transfer_id=$1", [
          t.id,
        ])
      ).rowCount,
      0,
    );
  }
  const w = await admin("schoolWorkflow"),
    events = timeline(w).filter((e) => ids.includes(e.recipeId));
  assert.equal(events.filter((e) => e.kind === "RETURN").length, 3);
  const total = project(w.plans, w.bins, events);
  assert.equal(total.open.size, 0);
  assert.equal(total.total.received, 3);
  assert.equal(total.total.sent, 3);
  const done = report();
  for (const key of [
    "return_drift",
    "seal_drift",
    "seal_check_drift",
    "stock_drift",
  ])
    assert.equal(done[key], "0", key);
  for (const [key, n] of Object.entries({
    warehouse_returns: 3,
    rejected_deliveries: 3,
    replacements_acknowledged: 3,
    quarantined_books: 8,
    missing_books: 1,
  }))
    assert.equal(+done[key] - Number(before[key]), n, key);
});

test(
  "Mobile staff reject a torn bag, confirm return and accept only a counted replacement",
  { skip: process.env.NBBH_FULFILMENT_BROWSER !== "yes" },
  async () => {
    const browser = await chromium.launch({
      executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
      args: ["--no-sandbox"],
    });
    const click = (p, name) =>
      p.getByRole("button", { name, exact: true }).click();
    async function staff(userId, view) {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
      });
      page.setDefaultTimeout(14000);
      page.on("dialog", (d) => d.accept());
      await page.goto("http://127.0.0.1:4101");
      await page.getByLabel("Staff ID").fill(userId);
      await page.getByLabel("Password").fill(users[userId]);
      await click(page, "Sign in");
      await click(page, view);
      return page;
    }
    try {
      const [original] = (
        await station("bulkPack", {
          plans: [{ recipeId: ids[0], quantity: 1 }],
          checked: true,
          reason: "Mobile delivery exception",
        })
      ).items;
      await verifyPacked(admin, original.id);
      const t = await dispatch(original.id);
      const campus = await staff("warehouse", "Mobile handover");
      await campus.getByLabel("Scan incoming bag").fill(original.id);
      await click(campus, "Report a delivery problem");
      await campus
        .getByRole("combobox", { name: "Problem", exact: true })
        .selectOption("DAMAGED_SEAL");
      await campus
        .getByLabel("Rejection notes")
        .fill("Outer tamper strip torn");
      await campus.getByRole("checkbox", { name: /isolated the bag/ }).check();
      await click(campus, "Reject delivery");
      await campus.getByText(/School rejection recorded/).waitFor();
      const bench = await staff("bags", "Delivery exceptions");
      await bench.getByRole("combobox", { name: "Delivery case" }).selectOption(t.id);
      await bench.getByLabel("Returned bag ID").fill(original.id);
      await bench.getByLabel("Return reference").fill(uuid());
      for (const [i, line] of original.items.entries())
        await bench
          .locator('input[name="line' + i + '"]')
          .fill(String(line.quantity));
      await bench.getByRole("checkbox", { name: /custody/ }).check();
      await click(bench, "Confirm warehouse return");
      await bench.getByRole("checkbox", { name: /verified the class/ }).check();
      await click(bench, "Pack replacement");
      await bench.getByText(/Replacement packed\. Request/).waitFor();
      const { newBag } = await find(station, t.id);
      await verifyPacked(admin, newBag);
      const shipped = await dispatch(newBag);
      await click(campus, "Refresh cases");
      await campus.getByLabel("Scan incoming bag").fill(newBag);
      await campus.getByLabel("Physical seal ID on arrival").fill(shipped.seal);
      await campus
        .getByRole("checkbox", { name: /intact physical seal/ })
        .check();
      await click(campus, "Acknowledge bag");
      assert.equal((await find(school, t.id)).received, null);
      await campus
        .getByRole("checkbox", { name: /counted every title/ })
        .check();
      await click(campus, "Acknowledge bag");
      await campus.getByText(/Replacement acknowledged ·/).waitFor();
      await click(campus, "Replay case");
      await campus.getByText(/Read-only replay/).waitFor();
      assert.equal((await find(school, t.id)).seal, shipped.seal);
    } finally {
      await browser.close();
    }
  },
);
