import { interrupt } from "./interrupted-post.mjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { call } from "../packages/api-client/index.ts";
import { evidence } from "./openings.mjs";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const base = "http://127.0.0.1:" + (process.env.PORT || 4100);
const users = JSON.parse(readFileSync(".local/test/users.json"));
const tokens = [];
async function login(userId) {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  tokens.push(token);
  return (op, body = {}, row = {}, key = randomUUID()) =>
    call(op, { base, token, body, id: row.id, version: row.version, key });
}
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const button = (p, name) => p.getByRole("button", { name, exact: true });
async function open(userId, view) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(20000);
  await page.goto("http://127.0.0.1:4101");
  await page.getByLabel("Staff ID").fill(userId);
  await page.getByLabel("Password").fill(users[userId]);
  await button(page, "Sign in").click();
  await button(page, view).click();
  return page;
}
async function fill(scope, task) {
  await scope.getByLabel("Sample bag ID", { exact: true }).fill(task.bagId);
  for (const x of task.items)
    await scope
      .getByLabel("Count " + x.skuId, { exact: true })
      .fill(String(x.quantity));
  await scope.getByLabel(/I verified the intact seal/).check();
  await scope.getByLabel("New seal ID").fill(randomUUID());
  await scope
    .getByLabel("Opening notes")
    .fill("Physical seal and quantity checked");
}
try {
  const [bags, admin, controller] = await Promise.all(
    ["bags", "admin", "controller"].map(login),
  );
  const reason = "Synthetic independent opening";
  const { items } = await bags("bulkPack", {
    reason,
    checked: true,
    plans: [{ recipeId: "A-5-Hindi", quantity: 3 }],
  });
  const task = (await admin("sampleDesk")).items.find((t) =>
    t.members.includes(items[0].id),
  );
  assert.ok(task);
  const phone = await open("admin", "Mobile handover");
  // The scanner mounts before the task list and plans arrive.
  await phone.getByRole("heading", { name: /Independent checks · [1-9]\d* open/ }).waitFor();
  await fill(phone, task);
  await phone.route("**/api/v1/sample-openings", (route) => route.abort(), {
    times: 1,
  });
  const inspect = "sample-openings/" + task.id + "/inspect";
  assert.equal(
    await interrupt(
      phone,
      inspect,
      button(phone, "Record independent opening"),
      "Retry sample check action",
    ),
    task.id,
  );
  await phone.getByText(/Check passed\./).waitFor();
  await phone.getByText(/Sample check action saved/).waitFor();
  assert.ok(await phone.getByLabel("Sample bag ID").isDisabled());
  await button(phone, "Refresh checks").click();
  await phone.getByLabel("Sample bag ID").fill(task.bagId);
  await phone.getByText(/No unique open check/).waitFor();
  assert.equal(await phone.getByText(/Sample check action saved/).count(), 0);
  assert.equal(
    (await admin("sampleDesk")).items.find((t) => t.id === task.id).state,
    "PASSED",
  );
  await phone.close();
  console.log(
    "PASS lost mobile inspection response, identical retry and refresh after dropped readback",
  );
  const dispatched = await bags("requestOpening", {
    bagId: task.bagId,
    destination: "shop",
  });
  const sender = await open("bags", "Stock control");
  await sender.getByText(/Independent sample openings/).click();
  const match = (page) =>
    page
      .locator("article")
      .filter({ hasText: task.bagId })
      .filter({ hasText: "Dispatch" });
  await match(sender).getByText("Cancel dispatch opening").waitFor();
  assert.equal(await match(sender).getByLabel("New seal ID").count(), 0);
  await sender.close();
  const stock = await open("admin", "Stock control");
  await stock.getByText(/Independent sample openings/).click();
  const row = match(stock);
  await fill(row, dispatched);
  const issue = await controller(
    "checkOpening",
    { ...evidence(dispatched), intact: false },
    dispatched,
  );
  assert.equal(issue.state, "INVESTIGATE");
  await button(stock, "Refresh").click();
  await row.getByText(/Last check failed/).waitFor();
  assert.equal(await row.getByText("Cancel dispatch opening").count(), 0);
  for (const label of [
    "Sample bag ID",
    "New seal ID",
    "Opening notes",
    ...task.items.map((x) => "Count " + x.skuId),
  ])
    assert.equal(
      await row.getByLabel(label, { exact: true }).inputValue(),
      "",
      label,
    );
  assert.equal(
    await row.getByLabel(/I verified the intact seal/).isChecked(),
    false,
  );
  await fill(row, issue);
  await button(row, "Record recount").click();
  await row.getByText(/PASSED/).waitFor();
  const passed = (await admin("sampleDesk")).items.find(
    (t) => t.id === issue.id,
  );
  assert.ok(passed.seal);
  const key = randomUUID();
  for (let i = 0; i < 2; i++) {
    const result = await bags("cancelOpening", { reason }, passed, key);
    assert.equal(result.state, "CANCELLED");
    assert.equal(result.seal, null);
  }
  for (const item of items)
    await bags("breakBag", { recipeId: null, reason, checked: true }, item);
  console.log(
    "PASS independent recount starts blank and warehouse cancellation and replay conceal the seal",
  );
  const reference = "PO-" + randomUUID().slice(0, 8).toUpperCase();
  // Saving a new order restores that list to page one, even on retry.
  const findOrder = stock.getByLabel("Search purchase orders", { exact: true });
  await findOrder.fill(reference + "-NO-MATCH");
  await button(stock, "Find purchase orders").click();
  await stock.getByRole("search", { name: "Filter purchase orders" })
    .getByRole("status").filter({ hasText: /0 shown/ }).waitFor();
  const draft = stock
    .locator("details")
    .filter({ hasText: "New purchase order" });
  await draft.locator("summary").click();
  await draft.getByLabel("Document reference").fill(reference);
  await draft.getByLabel("Publisher ID").fill("P41");
  await draft.getByLabel("Destination").selectOption("shop");
  await draft
    .getByLabel("Expected arrival")
    .fill(new Date(Date.now() + 172800000).toISOString().slice(0, 16));
  await draft.getByLabel("SKU 1").fill("BK40");
  await draft.getByLabel("Units 1").fill("3");
  const order = await interrupt(
    stock,
    "procurement",
    button(draft, "Save purchase draft"),
    "Retry stock action",
  );
  await stock.getByText(new RegExp(reference + ".*DRAFT")).waitFor();
  assert.equal(await findOrder.inputValue(), "");
  const purchases = (await admin("stockDesk")).purchases.filter(
    (p) => p.reference === reference,
  );
  assert.equal(purchases.length, 1);
  assert.equal(purchases[0].id, order);
  assert.equal(purchases[0].approver, null);
  console.log(
    "PASS one unapproved purchase draft after an interrupted submission",
  );

  // Use a real label from a single committed bag. Retry may only recover this bag.
  const bench = await open("bags", "Packing bench");
  const pack = bench.getByLabel("Pack A-5-Hindi", { exact: true });
  await pack.fill("1");
  // Simulate the selected booklist being withdrawn between two bench reads.
  await bench.route(
    "**/api/v1/packing",
    async (route) => {
      const response = await route.fetch();
      const desk = await response.json();
      desk.recipes = desk.recipes.filter((row) => row.id !== "A-5-Hindi");
      await route.fulfill({ response, json: desk });
    },
    { times: 1 },
  );
  await button(bench, "Refresh stock").click();
  await bench.getByText(/selected booklists are no longer available/).waitFor();
  assert.ok(await button(bench, "Seal selected bags").isDisabled());
  await button(bench, "Remove 1 × A-5-Hindi").click();
  await button(bench, "Refresh stock").click();
  await pack.fill("1");
  await bench
    .getByLabel("Batch reference or reason")
    .fill("Isolated packing bench retry");
  await bench.getByLabel(/I checked all editions/).check();
  await bench.route("**/api/v1/sealed-transfers", (route) => route.abort(), {
    times: 1,
  });
  bench.once("dialog", (d) => d.accept());
  const bagId = await interrupt(
    bench,
    "packing",
    button(bench, "Seal selected bags"),
    "Retry packing action",
  );
  const label = bench.locator(".bag-label b");
  await label.waitFor();
  assert.equal(await label.count(), 1);
  assert.equal(await label.innerText(), bagId);
  await bench.getByText(/Packing action saved/).waitFor();
  assert.ok(await button(bench, "Seal selected bags").isDisabled());
  await button(bench, "Refresh stock").click();
  await bench.getByText(/Packing action saved/).waitFor({ state: "hidden" });
  assert.equal(await label.innerText(), bagId);
  async function verifyNewBag(stage) {
    const current = (await admin("sampleDesk")).items.find(
      (t) => t.stage === stage && t.bagId === bagId && t.state === "PENDING",
    );
    assert.ok(current);
    const checked = await admin("checkOpening", evidence(current), current);
    assert.equal(checked.state, "PASSED");
    return checked.seal;
  }
  await verifyNewBag("PACK");
  await button(bench, "Refresh stock").click();
  await bench.getByLabel("Scan or enter bag ID").fill(bagId);
  await button(bench, "Check bag").click();
  await bench.getByText("Transfer sealed bag", { exact: true }).click();
  await bench.getByLabel("Send to").selectOption("shop");
  await interrupt(
    bench,
    "sample-openings",
    button(bench, "Request sample opening"),
    "Retry packing action",
  );
  await bench.getByText(/dispatch to shop.*PENDING/).waitFor();
  const serial = await verifyNewBag("DISPATCH");
  await button(bench, "Refresh stock").click();
  await bench.getByText(/dispatch to shop.*PASSED/).waitFor();
  await bench.getByText("Transfer sealed bag", { exact: true }).click();
  await bench.getByLabel("Send to").selectOption("shop");
  assert.deepEqual(
    await bench
      .getByLabel("Send to")
      .locator("option")
      .evaluateAll((options) => options.map((o) => o.value).filter(Boolean)),
    ["shop"],
  );
  // Advance only the browser clock. Never change the signed inspection record.
  await bench.clock.setFixedTime(Date.now() + 25 * 60 * 60 * 1000);
  await button(bench, "Refresh stock").click();
  await bench.getByText(/dispatch check expired/i).waitFor();
  assert.equal(await button(bench, "Dispatch bag").count(), 0);
  assert.equal(await button(bench, "Request sample opening").count(), 0);
  await bench.clock.setFixedTime(Date.now());
  await button(bench, "Refresh stock").click();
  await bench.getByLabel("Send to").selectOption("shop");
  await bench.getByLabel("Physical seal ID at dispatch").fill(serial);
  await bench.getByLabel("Dispatch reference").fill("OUT-" + reference);
  await bench
    .getByLabel("Arrival (IST)")
    .fill(new Date(Date.now() + 172800000).toISOString().slice(0, 16));
  await bench.getByLabel(/I verified the label/).check();
  bench.once("dialog", (d) => d.accept());
  const shipment = await interrupt(
    bench,
    "sealed-transfers",
    button(bench, "Dispatch bag"),
    "Retry packing action",
  );
  await bench.getByText(/Sealed transfers.*1 in transit/).waitFor();
  const receiver = await open("warehouse", "Packing bench");
  await receiver.getByText(/Sealed transfers.*1 in transit/).click();
  const parcel = receiver
    .locator("article")
    .filter({ hasText: "OUT-" + reference });
  await parcel.getByLabel("Scan incoming bag").fill(bagId);
  await parcel.getByLabel("Physical seal ID on arrival").fill(serial);
  await parcel.getByLabel("Receipt reference").fill("IN-" + reference);
  await parcel.getByLabel(/I checked the intact seal/).check();
  receiver.once("dialog", (d) => d.accept());
  await interrupt(
    receiver,
    "sealed-transfers/" + shipment + "/receive",
    button(parcel, "Receive sealed bag"),
    "Retry packing action",
  );
  await parcel.getByText(new RegExp("Received IN-" + reference)).waitFor();
  assert.equal(
    (await bags("bagTransfers")).items.filter(
      (t) => t.bagId === bagId && t.received,
    ).length,
    1,
  );
  await receiver.getByLabel("Scan or enter bag ID").fill(bagId);
  await button(receiver, "Check bag").click();
  await receiver
    .getByLabel("Reason", { exact: true })
    .fill("Verify label retirement after delivery");
  await receiver.getByLabel(/I checked the contents/).check();
  receiver.once("dialog", (d) => d.accept());
  await interrupt(
    receiver,
    "packing/" + bagId + "/open",
    button(receiver, "Unpack or repack"),
    "Retry packing action",
  );
  await button(receiver, "Unpack or repack").waitFor({ state: "hidden" });
  await receiver.getByLabel("Scan or enter bag ID").fill(bagId);
  await button(receiver, "Check bag").click();
  await receiver.getByText(new RegExp(bagId + ".*Retired")).waitFor();
  assert.equal(await receiver.locator(".bag-label").count(), 0);
  console.log(
    "PASS unavailable booklist guard and one retired bag after an interrupted unpack",
  );
  console.log(
    "PASS interrupted bag packing, sample request, dispatch and receiving recovered once",
  );
} finally {
  await browser.close();
  for (const token of tokens) await call("logout", { token, base, body: {} });
}
