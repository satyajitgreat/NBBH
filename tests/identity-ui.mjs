import { mockApiReply } from "./mock-api-reply.mjs";
import { interrupt } from "./interrupted-post.mjs";
import { chromium } from "playwright-core";
import fs from "node:fs";
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import pg from "pg";
import { otp } from "../dist/apps/api/identity.js";
const env = process.env.APP_ENV;
assert.equal(process.env.NBBH_DRILL, "disposable");
assert.equal(new URL(process.env.DATABASE_URL).pathname, "/nbbh_test");
if (env !== "test") throw Error("Disposable test environment only");
const users = JSON.parse(fs.readFileSync(".local/" + env + "/users.json"));
const staff = "http://127.0.0.1:4101";
const click = (p, name) => p.getByRole("button", { name, exact: true }).click();
const uid = "invited" + randomBytes(5).toString("hex"),
  email = uid + "@example.invalid",
  password = randomBytes(18).toString("hex");
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  await db.connect();
  const a = await browser.newPage({ viewport: { width: 1024, height: 900 } });
  a.setDefaultTimeout(8000);
  a.on("dialog", (d) =>
    d.type() === "prompt" ? d.accept("Lost handset") : d.accept(),
  );
  await a.goto(staff);
  await a.getByLabel("Staff ID").fill("admin");
  await a.getByLabel("Password").fill(users.admin);
  await click(a, "Sign in");
  await a.getByText("Sign out").waitFor();
  await click(a, "Staff access");
  await a.getByRole("heading", { name: "Staff access" }).waitFor();
  await a.getByLabel("Staff ID").fill(uid);
  await a.getByLabel("Verified work email").fill(email);
  await a.getByLabel("Assigned location").fill("A");
  await a.getByLabel("Role").selectOption("CASHIER");
  const retry = "Retry staff access action";
  const queued = await interrupt(
    a,
    "admin/staff/invite",
    a.getByRole("button", { name: "Queue invitation" }),
    retry,
  );
  await a.getByText(uid + " · CASHIER · A").waitFor();
  const invite = (
    await db.query("select id,status from staff_invites where uid=$1", [uid])
  ).rows[0];
  assert.equal(invite.status, "QUEUED");
  assert.equal(queued, invite.id);
  assert.equal(await a.getByLabel("Verified work email").inputValue(), "");
  const box = a.locator("div.box", { hasText: uid + " · CASHIER · A" });
  const resend = box.getByRole("button", { name: "Invalidate and requeue" });
  const retryStaff = a.getByRole("button", { name: retry });
  const manage = "admin/staff/" + invite.id;
  const pattern = "**/api/v1/" + manage;
  const attempts = [];
  // The seeded administrator has no MFA registration. Model expiry on retry
  // after committing the first POST, then allow the real command replay.
  await a.route(pattern, async (route) => {
    const req = route.request();
    attempts.push({
      body: req.postDataJSON(),
      key: req.headers()["idempotency-key"],
    });
    if (attempts.length === 2)
      return route.fulfill({
        status: 403,
        json: mockApiReply(route, { code: "FRESH_MFA_REQUIRED" }),
      });
    const response = await route.fetch();
    assert.equal(response.status(), 200);
    if (attempts.length === 1) return route.abort();
    return route.fulfill({ response });
  });
  await resend.click();
  await retryStaff.click();
  await a.getByText(/then retry this same staff action/).waitFor();
  assert.ok(await resend.isDisabled());
  assert.ok(await a.getByLabel("Verified work email").isDisabled());
  const stepUp = "**/api/v1/sessions/verify";
  await a.route(
    stepUp,
    (route) => route.fulfill({ json: mockApiReply(route, { verified: true }) }),
    { times: 1 },
  );
  const code = a.getByLabel(/Fresh authenticator code/);
  await code.fill("123456");
  await click(a, "Verify administrator session");
  await a.getByText(/Verified at/).waitFor();
  assert.equal(await code.inputValue(), "");
  await retryStaff.click();
  await retryStaff.waitFor({ state: "hidden" });
  assert.ok(attempts[0].key);
  assert.deepEqual(attempts, [attempts[0], attempts[0], attempts[0]]);
  assert.deepEqual(Object.keys(attempts[0].body).sort(), ["action", "reason"]);
  await a.unroute(pattern);
  const storage = await a.evaluate(() =>
    JSON.stringify([localStorage, sessionStorage]),
  );
  assert.equal(storage.includes(email), false);
  assert.equal(storage.includes(attempts[0].key), false);
  console.log(
    "PASS staff invitation and requeue interruptions preserve the command across a simulated verification challenge",
  );
  const token = randomBytes(32).toString("hex");
  await db.query(
    "update staff_invites set status='SENT',token_hash=$2,expires=now()+interval '30 minutes' where id=$1",
    [invite.id, createHash("sha256").update(token).digest("hex")],
  );
  const e = await browser.newPage({ viewport: { width: 390, height: 844 } });
  e.setDefaultTimeout(8000);
  await e.goto(staff + "/#invite=" + token);
  await e.getByRole("heading", { name: "Activate employee access" }).waitFor();
  const seed = (await e.locator("code").textContent()).trim();
  assert.match(seed, /^[A-Z2-7]{32}$/);
  const step = Math.floor(Date.now() / 30000);
  await e.getByLabel(/New password/).fill(password);
  await e.getByLabel("First authenticator code").fill(otp(seed, step));
  await click(e, "Activate account");
  const activated = e.getByText("Activated " + uid);
  const refusal = e.locator("form.box p.error");
  await Promise.any([activated.waitFor(), refusal.waitFor()]);
  if (!(await activated.isVisible()))
    throw Error("Activation refused: " + (await refusal.textContent()));
  const stored = (
    await db.query("select factor from staff_identity where uid=$1", [uid])
  ).rows[0];
  assert.ok(stored && !stored.factor.includes(seed));
  await e.getByLabel("Staff ID").fill(uid);
  await e.getByLabel("Password").fill(password);
  await e
    .getByLabel("Authenticator code")
    .fill(otp(seed, Math.max(step + 1, Math.floor(Date.now() / 30000))));
  await click(e, "Sign in");
  await e.getByText("Sign out").waitFor();
  await e.getByText(uid + " · CASHIER").waitFor();
  await click(a, "Refresh access and allocations");
  await box.getByText("USED").waitFor();
  await a.route(/\/api\/v1\/admin\/staff(?:\?.*)?$/, (route) => route.abort(), {
    times: 1,
  });
  const revoke = box.getByRole("button", { name: "Revoke access" });
  await interrupt(a, manage, revoke, retry);
  await a.getByText(/Staff access action saved/).waitFor();
  assert.ok(await revoke.isDisabled());
  await click(a, "Refresh access and allocations");
  await box.getByText("DISABLED").waitFor();
  const identity = (
    await db.query(
      "select u.active,i.revoked_at from users u join staff_identity i using(uid) where u.uid=$1",
      [uid],
    )
  ).rows[0];
  const {
    rows: [commands],
  } = await db.query("select count(*) n from commands where result->>'id'=$1", [
    invite.id,
  ]);
  assert.equal(
    Number(commands.n),
    3,
    "Only one command each for invitation, requeue and revocation",
  );
  assert.equal(identity.active, false);
  assert.ok(identity.revoked_at);
  await e.reload();
  await e.getByLabel("Staff ID").waitFor();
  console.log(
    "PASS browser staff invitation, activation with authenticator, sign-in and revocation",
  );
} finally {
  await browser.close();
  await db.end().catch(() => {});
}
