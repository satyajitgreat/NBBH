import { mockApiReply } from "./mock-api-reply.mjs";
import { checkExplicitSubmit } from "./explicit-decision.mjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";
assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(13000);
  const me = {
    userId: "counter",
    role: "CASHIER",
    locations: ["A"],
    deviceId: "synthetic",
    activeShiftId: randomUUID(),
    permissions: [],
  };
  const first = randomUUID(),
    second = randomUUID();
  let payee = { proposal: first, label: "First merchant", status: "VERIFIED" };
  let failRead = false,
    failWrite = false,
    wrong = false;
  const writes = [];
  await page.route("**/api/v1/**", (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname.split("/api/v1/")[1];
    if (path === "me") return route.fulfill({ json: mockApiReply(route, me) });
    if (path === "counter/payee")
      return failRead ? route.abort() : route.fulfill({ json: mockApiReply(route, payee) });
    if (req.method() === "POST") {
      writes.push({ path, body: req.postDataJSON() });
      if (path !== "counter/payee/check")
        return route.fulfill({
          status: 422,
          json: mockApiReply(route, { code: "UNEXPECTED_WRITE" }),
        });
      if (failWrite) return route.abort();
      if (wrong)
        return route.fulfill({
          json: mockApiReply(route, { ...payee, proposal: first, status: "VERIFIED" }),
        });
      payee = {
        ...payee,
        status:
          req.postDataJSON().address === "wrong@test" ? "BLOCKED" : "VERIFIED",
      };
      return route.fulfill({ json: mockApiReply(route, payee) });
    }
    return route.fulfill({ json: mockApiReply(route, { items: [] }) });
  });
  await page.goto("http://127.0.0.1:4101");
  const title = page
    .locator("summary")
    .filter({ hasText: "Physical UPI sign" });
  const refresh = page.getByRole("button", {
    name: "Refresh sign status",
    exact: true,
  });
  const verify = page.getByRole("button", {
    name: "Verify physical sign",
    exact: true,
  });
  const field = page.getByLabel("Address read from physical QR");
  const status = async (text) => {
    await title.filter({ hasText: text }).waitFor();
  };
  await status("VERIFIED");
  await title.click();
  await field.fill("previous@test");
  await checkExplicitSubmit(field);
  failRead = true;
  await refresh.click();
  await page
    .getByText(/Sign check unavailable/)
    .first()
    .waitFor({ timeout: 4800 });
  assert.ok(!(await title.innerText()).includes("VERIFIED"));
  assert.equal(await field.count(), 0);
  failRead = false;
  payee = {
    proposal: second,
    label: "Second merchant",
    status: "CHECK_REQUIRED",
  };
  await refresh.click();
  await status("Second merchant");
  assert.equal(await field.inputValue(), "");
  await field.fill("upi://pay?pa=wrong@test");
  assert.ok(await verify.isDisabled());
  await field.fill("school@test");
  wrong = true;
  await verify.click();
  await status("Sign check unavailable");
  assert.equal(await field.count(), 0);
  assert.deepEqual(writes[0], {
    path: "counter/payee/check",
    body: { proposal: second, address: "school@test" },
  });
  wrong = false;
  await refresh.click();
  await field.fill("school@test");
  await verify.click();
  await status("VERIFIED");
  if (!(await field.isVisible())) await title.click();
  failWrite = true;
  await field.fill("wrong@test");
  await verify.click();
  await status("Sign check unavailable");
  await refresh.click();
  await status("CHECK_REQUIRED");
  assert.equal(await field.inputValue(), "");
  failWrite = false;
  await field.fill("wrong@test");
  await verify.click();
  await status("BLOCKED");
  await page.getByText(/Remove the sign/).waitFor();
  assert.equal(await field.count(), 0);
  assert.equal(writes.length, 4);
  assert.ok(writes.every((x) => x.path === "counter/payee/check"));
  assert.ok(
    await page.evaluate(
      () =>
        !JSON.stringify([localStorage, sessionStorage]).includes("@test") &&
        document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  );
  console.log(
    "PASS 390px physical sign refresh, changed merchant, lost verification, incorrect result and blocked sign",
  );
} finally {
  await browser.close();
}
