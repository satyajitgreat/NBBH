import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { call } from "../packages/api-client/index.ts";

if (process.env.APP_ENV !== "test") throw Error("Isolated test only");
const users = JSON.parse(readFileSync(".local/test/users.json"));
const base = "http://127.0.0.1:4100";
await assert.rejects(call("trainingReplay", { base }), { status: 401 });
for (const userId of ["cashier", "manager", "warehouse"]) {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  const get = () => call("trainingReplay", { base, token });
  if (userId === "cashier") await assert.rejects(get(), { status: 403 });
  else assert.equal((await get()).workflow.events.length, 497);
}

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(12000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const text = (s) => page.getByText(s, { exact: true }).waitFor();
  async function download(name) {
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      click(name),
    ]);
    return readFileSync(await file.path());
  }
  const fits = async () =>
    assert.ok(
      await page
        .locator(".wf-training")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
  await page.goto("http://127.0.0.1:4101");
  await page.getByLabel("Staff ID").fill("admin");
  await page.getByLabel("Password").fill(users.admin);
  await click("Sign in");
  await click("Live workflow");
  await page.locator(".wf").getByLabel("Class and booklist").waitFor();
  let requests = 0, release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route("**/school-workflow", async route => {
    requests++;
    await held;
    await route.continue();
  });
  const started = page.waitForRequest(r => r.url().endsWith("/school-workflow"));
  await click("Refresh workflow");
  await started;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  release();
  await page.waitForFunction(() => !document.querySelector(".wf button.light")?.disabled);
  assert.equal(requests, 1);
  await page.unroute("**/school-workflow");
  const unexpected = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" || r.url().endsWith("/school-workflow"))
      unexpected.push(r.url());
  });
  await click("Eastern Carrier demo");
  await text("All 115 sets acknowledged");
  await fits();
  await click("Replay all");
  await click("Pause replay");
  await click("10-book shortage");
  await text("Event 12 / 497");
  assert.ok(await button("Receipts CSV").isDisabled());
  await click("RV-05-B complete");
  await text("Event 17 / 497");
  await page.getByLabel("Jump to milestone").selectOption("447");
  const prefix = (await download("Receipts CSV"))
    .toString()
    .trim()
    .split(/\r?\n/);
  assert.equal(prefix.length, 66);
  assert.ok(prefix.slice(1).every((row) => row.includes("Lakeview School")));
  await click("Acknowledgements · 115");
  await text("115 of 115 acknowledgements");
  await fits();
  const raw = await download("Download receipts CSV");
  // Original 15-column UTF-8 export with BOM and CRLF, including all IDs and times.
  assert.equal(
    createHash("sha256").update(raw).digest("hex"),
    "05b7c0a4ac1449f6fcd285ef695d888e5a0b963ff0eb149504c7298c1b4495d9",
  );
  await page
    .getByRole("combobox", { name: "School", exact: true })
    .selectOption({ label: "Riverside Academy" });
  await page
    .getByRole("combobox", { name: "Class", exact: true })
    .selectOption({ label: "Class 5" });
  await text("30 of 115 acknowledgements");
  await page
    .getByRole("searchbox", { name: "Find a receipt" })
    .fill("nb27-rv-05-b-001");
  await text("1 of 115 acknowledgements");
  assert.equal(
    (await download("Download receipts CSV")).toString().trim().split(/\r?\n/)
      .length,
    2,
  );
  await click("ACK-RV-05-B-001");
  await text("Event 448 / 497");
  await click("Final reconciliation");
  await text("Reconciliation passed");
  await fits();
  assert.deepEqual(
    JSON.parse(await download("Download report JSON")),
    JSON.parse(readFileSync("apps/api/training/reconciliation.json")),
  );
  assert.deepEqual(unexpected, []);
  await click("Back to live");
  await button("Refresh workflow").waitFor();
  assert.equal(await page.locator(".wf-training").count(), 0);
  console.log(
    "PASS authenticated Eastern Carrier playback, receipt evidence, downloads and live isolation",
  );
} finally {
  await browser.close();
}
