import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import pg from "pg";
import { target } from "../database/target.mjs";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const db = new pg.Client(target().config);
const users = JSON.parse(readFileSync(".local/test/users.json", "utf8"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const click = (p, name) => p.getByRole("button", { name, exact: true }).click();
const url = "http://127.0.0.1:4101";
const sku = "QAIMP" + randomUUID().slice(0, 8).toUpperCase();
const title = "A new reader " + sku;
const csv =
  "skuId,title,pricePaise,publisher\n" + sku + "," + title + ",12000,P1";
const list = (r) =>
  r.request().method() === "GET" &&
  new URL(r.url()).pathname === "/api/v1/imports";
async function sign(id) {
  const p = await browser.newPage();
  p.setDefaultTimeout(25000);
  p.on("dialog", (d) => d.accept());
  await p.goto(url);
  await p.getByLabel("Staff ID").fill(id);
  await p.getByLabel("Password").fill(users[id]);
  await click(p, "Sign in");
  const [initial] = await Promise.all([
    p.waitForResponse(list),
    click(p, "Imports"),
  ]);
  assert.equal(initial.status(), 200);
  await p.getByLabel("Catalogue CSV").waitFor();
  return p;
}
async function interruptFirst(p, pattern) {
  const log = [];
  await p.route(pattern, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    log.push({
      key: route.request().headers()["idempotency-key"],
      id: body.id,
      status: response.status(),
    });
    if (log.length === 1) return route.abort();
    await route.fulfill({ response });
  });
  return log;
}
try {
  await db.connect();
  const writer = await sign("admin");
  const staging = await interruptFirst(writer, "**/api/v1/imports");
  const draft = writer.getByLabel("Catalogue CSV");
  await draft.fill(csv);
  await click(writer, "Stage for review");
  await writer
    .getByRole("alert")
    .filter({ hasText: /No confirmation received/i })
    .waitFor();
  assert.equal(staging[0].status, 200);
  assert.equal(await draft.inputValue(), csv);
  const next = writer.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/imports"),
  );
  await click(writer, "Stage for review");
  await next;
  assert.equal(staging.length, 2);
  assert.ok(staging[0].key && staging[0].id);
  assert.deepEqual(
    staging[1],
    staging[0],
    "retry must recover the staged revision",
  );
  await writer.getByText("Saved revision 1", { exact: true }).waitFor();
  const id = staging[0].id;
  console.log(
    "PASS lost catalogue response replays the original batch and key",
  );
  const amended = csv.replace("12000", "12500");
  await draft.fill(amended);
  await writer.getByLabel("Revision reason").fill("Correct selling price");
  await writer.route("**/imports/" + id + "/history", (r) => r.abort(), {
    times: 1,
  });
  await click(writer, "Save revision");
  await writer.getByText(/Revision 2 was saved/i).waitFor();
  assert.equal(await draft.inputValue(), amended);
  assert.equal(
    await writer
      .getByRole("button", { name: "Save revision", exact: true })
      .isEnabled(),
    false,
  );
  await click(writer, "Open saved revision");
  await writer.getByText("Revision 2", { exact: true }).waitFor();
  await writer.getByText(/different administrator must publish/i).waitFor();
  assert.equal(
    await writer
      .getByRole("button", { name: "Publish import", exact: true })
      .count(),
    0,
  );
  const reviewer = await sign("controller");
  const batch = reviewer
    .getByRole("button", { name: /^Review admin/ })
    .filter({ hasText: id.slice(0, 8) });
  for (let n = 0; n < 10; n++) {
    await reviewer
      .getByRole("button", { name: "Refresh batches", exact: true })
      .and(reviewer.locator(":enabled"))
      .waitFor();
    if (await batch.count()) break;
    await click(reviewer, "More batches");
  }
  await batch.click();
  await reviewer.getByText("Check revision 2", { exact: true }).waitFor();
  assert.equal(
    await reviewer.getByLabel("Catalogue CSV").inputValue(),
    amended,
  );
  const confirm = reviewer.getByLabel(/I verified the publisher/);
  const posts = await interruptFirst(reviewer, "**/imports/" + id + "/post");
  await confirm.check();
  await click(reviewer, "Publish import");
  await reviewer
    .getByRole("alert")
    .filter({ hasText: /No confirmation received/i })
    .waitFor();
  assert.equal(posts[0].status, 200);
  assert.equal(await confirm.isChecked(), false);
  await confirm.check();
  await reviewer.route("**/api/v1/imports?*", (r) => r.abort(), { times: 1 });
  await click(reviewer, "Publish import");
  await reviewer.getByText(/Published 1 title/).waitFor();
  await reviewer
    .getByRole("alert")
    .filter({ hasText: /refresh batches/i })
    .waitFor();
  assert.equal(posts.length, 2);
  assert.ok(posts[0].key);
  assert.deepEqual(posts[1], posts[0]);
  assert.equal(
    await reviewer
      .getByRole("button", { name: "Publish import", exact: true })
      .count(),
    0,
  );
  await click(reviewer, "Refresh batches");
  const {
    rows: [actual],
  } = await db.query(
    `select
    (select count(*)::int from import_revisions where batch=$1) revisions,
    (select posted from imports where id=$1) reviewer,
    (select price::int from products where sku=$2) price,
    (select count(*)::int from moves where sku=$2) movements`,
    [id, sku],
  );
  assert.deepEqual(actual, {
    revisions: 2,
    reviewer: "controller",
    price: 12500,
    movements: 0,
  });
  console.log(
    "PASS revision confirmation, independent publication and one catalogue entry with no stock movement",
  );
} finally {
  await browser.close();
  await db.end();
}
