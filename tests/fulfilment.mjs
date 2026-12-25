import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { target } from "../database/target.mjs";
import { call } from "../packages/api-client/index.ts";
import { chromium } from "playwright-core";
import { evidence, verifyPacked, verifyDispatch } from "./openings.mjs";
import { timeline, project } from "../packages/workflow.ts";
if (process.env.APP_ENV !== "test") throw Error("Synthetic test only");
const db = new pg.Client(target().config);
await db.connect();
after(() => db.end());
const base = "http://127.0.0.1:" + (process.env.PORT || 4100);
const users = JSON.parse(readFileSync(".local/test/users.json", "utf8"));
async function login(userId) {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  return (op, body = {}, row = {}, key = uuid()) =>
    call(op, { base, token, body, id: row.id, version: row.version, key });
}
const ref = "RUN-" + uuid().slice(0, 8).toUpperCase();
const browser =
  process.env.NBBH_FULFILMENT_BROWSER === "yes"
    ? await chromium.launch({
        executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
        args: ["--no-sandbox"],
      })
    : null;
after(() => browser?.close());
const screen = "schoolFulfilment";
const inClass = (x) => x.recipeId === ref;
test("Packing, dispatch and receipt share a class history without leaking the expected seal", async () => {
  const [admin, sender, recipient, other, manager, cash] = await Promise.all(
    ["admin", "bags", "warehouse", "buyer", "manager", "cashier"].map(login),
  );
  await assert.rejects(cash(screen), { status: 403 });
  await assert.rejects(cash("schoolWorkflow"), { status: 403 });
  await db.query(
    `insert into recipes(id,event,detail) select $1,event,
 detail || jsonb_build_object('recipeId',$1::text,'classLabel',$1::text,'academicYear','2027-28','section','Blue')
 from recipes where id='A-5-Hindi'`,
    [ref],
  );
  const planned = (await sender(screen)).plans.find((p) => p.id === ref);
  assert.equal(planned.schoolId, "A");
  assert.equal(planned.languages, "Hindi");
  assert.ok(planned.buildable >= 2);
  assert.equal(planned.items.length, 3);
  assert.ok(!JSON.stringify(planned).includes("pricePaise"));
  assert.ok(!(await recipient(screen)).plans.some((p) => p.id === ref));
  const packing = browser ? await browserPack() : null;
  const { items } = packing
    ? { items: (await sender(screen)).waiting.filter(inClass) }
    : await sender("bulkPack", {
        plans: [{ recipeId: ref, quantity: 2 }],
        reason: "School fulfilment test",
        checked: true,
      });
  const [bag, sibling] = items;
  const waiting = async () => (await sender(screen)).waiting.filter(inClass);
  assert.equal((await waiting()).length, 2);
  assert.ok(
    (await waiting()).every((b) => b.stage === "PACK" && b.check === "PENDING"),
  );
  await verifyPacked(admin, bag.id, sibling.id);
  assert.ok((await waiting()).every((b) => b.reviewed && b.check === null));
  const inspected = packing
    ? await browserDispatch(packing, bag, admin)
    : await verifyDispatch(admin, sender, bag.id, "shop");
  const from = await sender(screen);
  if (!packing)
    assert.equal(from.waiting.find((b) => b.id === bag.id).destination, "shop");
  assert.ok(!JSON.stringify(from).includes(inspected.seal));
  const ship = packing
    ? from.shipments.find(inClass)
    : await sender("sendBag", {
        reference: ref,
        bagId: bag.id,
        destination: "shop",
        seal: inspected.seal,
        expectedAt: new Date(Date.now() + 86400000).toISOString(),
        checked: true,
      });
  assert.deepEqual(
    (await waiting()).map((x) => x.id),
    [sibling.id],
  );
  for (const who of [admin, manager, sender, recipient]) {
    const v = await who(screen),
      item = v.shipments.find((x) => x.id === ship.id);
    assert.equal(item.recipeId, ref);
    assert.ok(
      item.verified &&
        item.packed &&
        item.reviewed &&
        !item.received &&
        !item.seal,
    );
    assert.ok(!JSON.stringify(v).includes(inspected.seal));
    const plan = v.plans.find((p) => p.id === ref);
    assert.equal(plan.section, "Blue");
    if (who === recipient || who === manager) {
      assert.equal(plan.station, false);
      assert.equal(plan.buildable, 0);
      assert.ok(!v.waiting.some(inClass));
    }
  }
  assert.ok(!JSON.stringify(await other(screen)).includes(ref));
  const body = {
    reference: "ACK-" + ref,
    bagId: bag.id,
    seal: inspected.seal,
    checked: true,
  };
  await assert.rejects(other("receiveBag", body, ship), { status: 403 });
  await assert.rejects(
    recipient("receiveBag", { ...body, bagId: sibling.id }, ship),
    { code: "WRONG_SEAL" },
  );
  await assert.rejects(
    recipient("receiveBag", { ...body, seal: "INVALID" }, ship),
    { code: "WRONG_SECURITY_SEAL" },
  );
  assert.equal(
    (await recipient(screen)).shipments.find((x) => x.id === ship.id).received,
    null,
  );
  for (const who of [admin, manager, sender, recipient]) {
    const flow = await who("schoolWorkflow");
    const live = flow.events.filter(inClass);
    assert.equal(live.filter((e) => e.kind === "DISPATCH").length, 1);
    assert.ok(!JSON.stringify(flow).includes(inspected.seal));
    assert.ok(!JSON.stringify(flow).includes("pricePaise"));
    assert.ok(!JSON.stringify(flow).includes("INVALID"));
    if (who === recipient || who === manager) {
      assert.ok(!live.some((e) => e.kind === "PACK"));
      assert.deepEqual(
        live
          .filter((e) => e.kind === "DENIED")
          .map((e) => e.cause)
          .sort(),
        ["BAG", "SEAL"],
      );
    }
    if (who === sender) assert.ok(!live.some((e) => e.kind === "DENIED"));
  }
  assert.ok(!JSON.stringify(await other("schoolWorkflow")).includes(ref));
  if (browser) await browserReceipt(bag.id, body);
  else {
    const key = uuid();
    await recipient("receiveBag", body, ship, key);
    await recipient("receiveBag", body, ship, key);
  }
  await assert.rejects(recipient("receiveBag", body, ship), {
    code: "ALREADY_RECEIVED",
  });
  const result = (await admin(screen)).shipments.filter(inClass);
  assert.equal(result.length, 1);
  assert.equal(result[0].receipt, body.reference);
  assert.equal(result[0].receiver, "warehouse");
  assert.equal(result[0].seal, inspected.seal.toUpperCase());
  // A second leg keeps its own chain of custody. The first site must not see it.
  const next = await verifyDispatch(admin, recipient, bag.id, "warehouse");
  const leg = await recipient("sendBag", {
    reference: "NEXT-" + ref,
    bagId: bag.id,
    destination: "warehouse",
    seal: next.seal,
    expectedAt: new Date(Date.now() + 86400000).toISOString(),
    checked: true,
  });
  assert.equal((await admin(screen)).shipments.filter(inClass).length, 2);
  assert.deepEqual(
    (await sender(screen)).shipments.filter(inClass).map((t) => t.id),
    [ship.id],
  );
  await other(
    "receiveBag",
    {
      reference: "FINAL-" + ref,
      bagId: bag.id,
      seal: next.seal,
      checked: true,
    },
    leg,
  );
  assert.equal((await other(screen)).shipments.filter(inClass).length, 1);
  const flow = await admin("schoolWorkflow"),
    events = timeline(flow).filter(inClass);
  const progress = (rows) => project(flow.plans, flow.bins, rows);
  const first = events.findIndex((e) => e.kind === "RECEIVE");
  assert.ok(first > 0);
  assert.equal(progress(events.slice(0, first)).open.size, 1);
  assert.equal(progress(events.slice(0, first)).total.received, 0);
  assert.equal(progress(events.slice(0, first + 1)).open.size, 0);
  assert.equal(progress(events).total.packed, 2);
  assert.equal(progress(events).total.sent, 2);
  assert.equal(progress(events).total.matched, 2);
  assert.equal(progress(events).open.size, 0);
  assert.equal(events.filter((e) => e.kind === "BATCH" && e.passed).length, 1);
  assert.deepEqual(
    events.filter((e) => e.kind === "RECEIVE").map((e) => e.seal),
    [inspected.seal, next.seal],
  );
  const origin = await sender("schoolWorkflow");
  assert.ok(!JSON.stringify(origin).includes(next.seal));
  assert.ok(!origin.events.some((e) => e.transfer === leg.id));
});

// Exercise the real staff pages and API in the integration run. The printed
// ID is entered manually so CI does not require a camera.
async function staffPage(userId, view) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(12000);
  page.on("dialog", (d) => d.accept());
  await page.goto("http://127.0.0.1:4101");
  await page.getByLabel("Staff ID").fill(userId);
  await page.getByLabel("Password").fill(users[userId]);
  await click(page, "Sign in");
  await click(page, view);
  await page.getByLabel("Find class or book").fill(ref);
  await click(page, "View class");
  return page;
}
const click = (page, name) =>
  page.getByRole("button", { name, exact: true }).click();
async function printPreview(page, button) {
  // Collect the rendered print sheet without a printer or a native dialog.
  await page.evaluate(() => {
    window.preview = null;
    window.print = () => {
      const sheet = document.querySelector(".sf-print");
      window.preview = {
        text: sheet.innerText,
        visible: sheet.offsetWidth > 0,
        labels: sheet.querySelectorAll("svg").length,
      };
    };
  });
  await page
    .getByRole("button", { name: button, exact: true })
    .evaluate((el) => {
      // Schedule the print action for the print media layout.
      window.printButton = el;
    });
  await page.emulateMedia({ media: "print" });
  await page.evaluate(() => window.printButton.click());
  await page.waitForFunction(() => window.preview !== null);
  const result = await page.evaluate(() => window.preview);
  await page.emulateMedia({ media: "screen" });
  assert.ok(result.visible && result.text.includes(ref));
  return result;
}
async function csv(page) {
  const download = page.waitForEvent("download");
  await click(page, "Class CSV");
  return readFileSync(await (await download).path(), "utf8");
}
async function browserPack() {
  const page = await staffPage("bags", "Packing & dispatch");
  await page.getByLabel("Number of sets").fill("2");
  await page
    .getByLabel("Batch reference or reason")
    .fill("School fulfilment test");
  await page.getByLabel(/I checked the editions/).check();
  await click(page, "Pack and assign labels");
  await page.getByText(/Batch packed\./).waitFor();
  await page.getByRole("button", { name: "Print class labels" }).waitFor();
  await page.getByRole("img", { name: /^Bag / }).waitFor();
  assert.equal((await printPreview(page, "Print class labels")).labels, 2);
  return page;
}
async function browserDispatch(page, bag, admin) {
  await click(page, "Refresh records");
  await page.getByLabel("Outgoing bag ID").fill(bag.id);
  await page.getByLabel("Receiving location").selectOption("shop");
  await click(page, "Request dispatch check");
  await page.getByText(/Check requested\./).waitFor();
  const task = (await admin("sampleDesk")).items.find(
    (s) => s.stage === "DISPATCH" && s.bagId === bag.id,
  );
  const checked = await admin("checkOpening", evidence(task), task);
  await click(page, "Refresh records");
  await page.getByLabel("Dispatch reference").fill(ref);
  await page
    .getByLabel("Expected arrival (IST)")
    .fill(new Date(Date.now() + 86400000).toISOString().slice(0, 16));
  await page.getByLabel("Physical seal ID at dispatch").fill(checked.seal);
  await page.getByLabel(/I checked the correct bag/).check();
  await click(page, "Dispatch bag");
  await page.getByText("Dispatched · " + ref, { exact: true }).waitFor();
  await page.getByRole("button", { name: "Print manifest" }).waitFor();
  const manifest = await printPreview(page, "Print manifest");
  assert.ok(
    manifest.text.includes(bag.id) && !manifest.text.includes(checked.seal),
  );
  assert.ok(!(await csv(page)).includes(checked.seal));
  await page.close();
  return checked;
}
async function browserReceipt(bagId, body) {
  const page = await staffPage("warehouse", "School receiving");
  const input = page.getByLabel("Scan incoming bag");
  await input.fill("NOT-THIS-BAG");
  await page.getByText(/No single incoming bag/).waitFor();
  await input.fill(bagId);
  const seal = page.getByLabel("Physical seal ID on arrival");
  await seal.fill("INVALID");
  await page.getByLabel("Receipt reference").fill(body.reference);
  await page.getByLabel(/I checked the correct bag/).check();
  await click(page, "Acknowledge bag");
  await page.getByText(/Seal mismatch/).waitFor();
  await seal.fill(body.seal);
  await click(page, "Acknowledge bag");
  await page
    .getByText("Acknowledged · " + body.reference, { exact: true })
    .waitFor();
  await page.getByRole("button", { name: "Print class receipts" }).waitFor();
  await page.getByText(/Seal · Matched/).waitFor();
  assert.ok(
    (await printPreview(page, "Print class receipts")).text.includes(
      body.reference,
    ),
  );
  const register = await csv(page);
  assert.ok(
    register.includes(body.reference) &&
      register.includes(body.seal.toUpperCase()),
  );
  assert.ok(
    await page
      .locator(".sf")
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  await click(page, "Replay transfers");
  await page
    .getByText("1 dispatched · 0 in transit · 1 acknowledged")
    .waitFor();
  await click(page, "Back to live");
  await input.fill(bagId);
  await page.getByText("Already received · " + body.reference).waitFor();
  await click(page, "Live workflow");
  const desk = page.locator(".wf");
  await desk.getByLabel("Class and booklist").selectOption(ref);
  await desk
    .locator(".wf-focus")
    .getByText(new RegExp(body.reference))
    .waitFor();
  const writes = [];
  page.on("request", (r) => {
    if (r.method() === "POST") writes.push(r.url());
  });
  const download = page.waitForEvent("download");
  await click(desk, "Receipts CSV");
  const receipts = readFileSync(await (await download).path(), "utf8")
    .trim()
    .split(/\r?\n/);
  assert.equal(receipts.length, 2);
  assert.ok(
    receipts[1].includes(body.reference) && receipts[1].includes(body.seal),
  );
  await click(desk, "Replay workflow");
  await click(desk, "Dispatch");
  await desk.getByRole("heading", { name: "Set dispatched" }).waitFor();
  assert.ok(
    await desk.getByRole("button", { name: "Receipts CSV" }).isDisabled(),
  );
  assert.ok(!(await desk.innerText()).includes(body.seal));
  await click(desk, "Next");
  await desk.getByRole("heading", { name: "Wrong bag blocked" }).waitFor();
  await click(desk, "Previous");
  await desk.getByLabel("Replay speed").selectOption("4");
  await click(desk, "Play replay");
  await desk.getByRole("button", { name: "Restart" }).waitFor();
  await desk
    .locator(".wf-focus")
    .getByText(new RegExp(body.reference))
    .waitFor();
  assert.ok(await desk.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await click(desk, "Back to live");
  await desk.getByRole("button", { name: "Replay workflow" }).waitFor();
  assert.deepEqual(writes, []);
  await page.close();
}
