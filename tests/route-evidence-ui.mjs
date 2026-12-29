import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import { randomUUID, createHash } from "node:crypto";
import assert from "node:assert/strict";
import { interrupt } from "./interrupted-post.mjs";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const users = JSON.parse(readFileSync(".local/test/users.json"));
const nonce = randomUUID().slice(0, 8).toUpperCase();
const ref = (tag) => tag + "-" + nonce;
const file = (tag) => ({
  name: ref(tag) + ".txt",
  mimeType: "text/plain",
  buffer: Buffer.from("Synthetic signed copy " + ref(tag)),
});
const hash = (tag) =>
  createHash("sha256").update(file(tag).buffer).digest("hex");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const button = (p, name) => p.getByRole("button", { name, exact: true });
const click = (p, name) => button(p, name).click();
const checks = "Representative checks and historical publishers";
const agreements = "Route agreements and direct payables";
const requests = [];
async function sign(user) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(15000);
  page.on("request", (r) => {
    if (r.method() === "POST" && /\/route-(checks|agreements)\//.test(r.url()))
      requests.push(r.postDataJSON());
  });
  await page.goto("http://127.0.0.1:4101");
  await page.getByLabel("Staff ID").fill(user);
  await page.getByLabel("Password").fill(users[user]);
  await click(page, "Sign in");
  await click(page, "Trade");
  return page;
}
const fields = {
  debtor: "School-A",
  authority: ref("AGT"),
  representative: ref("REP"),
  issuer: "School office",
  issued: "2025-01-01",
  expires: "2099-12-31",
  reason: "Checked synthetic paperwork",
};
async function enter(form, tag, values) {
  for (const [name, value] of Object.entries({
    ...fields,
    reference: ref(tag),
    proof: ref("DOC" + tag),
    ...values,
  })) {
    await form.locator('[name="' + name + '"]').fill(value);
  }
  await form.locator("input[type=file]").setInputFiles(file(tag));
}
try {
  const maker = await sign("admin");
  await maker.getByText(checks, { exact: true }).click();
  await maker.getByText("Verify, renew or disable a representative").click();
  const appointment = maker
    .locator("form")
    .filter({ hasText: "Submit identity check" });
  await enter(appointment, "ID", { displayName: "Synthetic representative" });
  const checkId = await interrupt(
    maker,
    "route-checks/representative",
    button(appointment, "Submit identity check"),
    "Retry route check action",
  );
  await maker.getByText(new RegExp(ref("ID") + ".*PENDING")).waitFor();
  assert.equal(await button(maker, "Approve check " + ref("ID")).count(), 0);
  assert.equal(await appointment.locator("input[type=file]").inputValue(), "");
  const reviewer = await sign("controller");
  await reviewer.getByText(checks, { exact: true }).click();
  await reviewer
    .getByLabel("Review check " + ref("ID"))
    .fill("Verified the appointment");
  const copy = reviewer.getByLabel("Independent copy for check " + ref("ID"));
  await copy.setInputFiles(file("OTHER"));
  const approve = button(reviewer, "Approve check " + ref("ID"));
  const [mismatch] = await Promise.all([
    reviewer.waitForResponse((r) =>
      r.url().endsWith("/route-checks/" + checkId + "/review"),
    ),
    approve.click(),
  ]);
  assert.equal((await mismatch.json()).code, "DOCUMENT_MISMATCH");
  await reviewer.getByRole("alert").first().waitFor();
  assert.equal(await button(reviewer, "Retry route check action").count(), 0);
  await copy.setInputFiles(file("ID"));
  await interrupt(
    reviewer,
    "route-checks/" + checkId + "/review",
    approve,
    "Retry route check action",
  );
  await reviewer.getByText(new RegExp(ref("ID") + ".*VERIFIED")).waitFor();
  for (const p of [maker, reviewer]) {
    await p.getByText(checks, { exact: true }).click();
    await p.getByText(agreements, { exact: true }).click();
  }
  await maker
    .getByText("Propose agreement or revision", { exact: true })
    .click();
  const form = maker
    .locator("form")
    .filter({ hasText: "Submit route agreement" });
  await enter(form, "SIGNED", { publishers: "P6,P7" });
  await form.getByLabel("Agent remittance").check();
  await form.getByLabel("Documented publisher adjustment").check();
  const agreement = await interrupt(
    maker,
    "route-agreements/proposals",
    button(form, "Submit route agreement"),
    "Retry agreement action",
  );
  await maker.getByText(new RegExp(ref("SIGNED") + ".*PENDING")).waitFor();
  assert.equal(await form.locator("input[type=file]").inputValue(), "");
  await click(reviewer, "Refresh agreements");
  await reviewer
    .getByLabel("Review agreement " + ref("SIGNED"))
    .fill("Matched the independent agreement copy");
  await reviewer
    .getByLabel("Independent copy for agreement " + ref("SIGNED"))
    .setInputFiles(file("SIGNED"));
  await interrupt(
    reviewer,
    "route-agreements/" + agreement + "/review",
    button(reviewer, "Approve terms " + ref("SIGNED")),
    "Retry agreement action",
  );
  await reviewer.getByText(new RegExp(ref("SIGNED") + ".*ACTIVE")).waitFor();
  assert.deepEqual(
    requests.map((r) => r.fingerprint),
    [
      "ID",
      "ID",
      "OTHER",
      "ID",
      "ID",
      "SIGNED",
      "SIGNED",
      "SIGNED",
      "SIGNED",
    ].map(hash),
  );
  assert.ok(requests.every((r) => !("document" in r)));
  assert.doesNotMatch(JSON.stringify(requests), /Synthetic signed copy|\.txt/);
  console.log(
    "PASS four interrupted evidence submissions, mismatched copy refused, no file contents or file name submitted",
  );
} finally {
  await browser.close();
}
