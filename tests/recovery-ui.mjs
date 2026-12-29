import { interrupt } from "./interrupted-post.mjs";
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import pg from "pg";
import { target } from "../database/target.mjs";
import { deliver } from "../scripts/invitation-delivery.mjs";
import { otp } from "../dist/apps/api/identity.js";
import { call } from "../packages/api-client/index.ts";
assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const db = new pg.Client(target().config);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  await db.connect();
  const base = "http://127.0.0.1:4100",
    url = "http://127.0.0.1:4101";
  const users = JSON.parse(readFileSync(".local/test/users.json"));
  const admin = (
    await call("login", {
      base,
      body: { userId: "admin", password: users.admin },
    })
  ).token;
  const make = async (userId, role) => {
    const row = await call("inviteStaff", {
      base,
      token: admin,
      body: {
        userId,
        email: userId + "@example.invalid",
        role,
        locationId: "A",
      },
    });
    let invitation;
    await deliver(
      db,
      row.id,
      { host: "staff.example.invalid", sender: "demo@example.invalid" },
      async (m) => {
        invitation = m.Message.Body.Text.Data.split("#invite=")[1];
        return { MessageId: "fixture-" + userId };
      },
    );
    const password = randomBytes(20).toString("hex");
    const seed = Array.from(
      randomBytes(32),
      (n) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[n % 32],
    ).join("");
    const code = (n) => otp(seed, Math.floor(Date.now() / 30000) + n);
    await call("activate", {
      base,
      body: { invitation, password, seed, otp: code(-1) },
    });
    return { id: row.id, password, userId, code };
  };
  const cashier = await make("recoverycashier", "CASHIER");
  const reviewer = await make("recoveryadmin", "ADMIN");
  const { token, deviceId } = await call("login", {
    base,
    body: {
      userId: cashier.userId,
      password: cashier.password,
      otp: cashier.code(0),
      deviceSecret: randomBytes(32).toString("hex"),
    },
  });
  const { shiftId } = await call("openShift", {
    base,
    token,
    body: { locationId: "A", deviceId, openingCashPaise: 2200 },
  });
  const grant = await call("allocateOffline", {
    base,
    token,
    body: { shiftId, loose: [{ skuId: "BK6", quantity: 2 }], bagIds: [] },
  });
  const reportId = crypto.randomUUID();
  const report = await call("recordClaim", {
    base,
    token,
    id: grant.id,
    key: reportId,
    body: {
      claimId: reportId,
      shiftId,
      reference: "000123450009",
      observed: new Date().toISOString(),
      amountPaise: 4500,
      noHandover: true,
    },
  });
  assert.equal(report.state, "UNVERIFIED");
  await assert.rejects(
    call("returnOffline", {
      base,
      token,
      id: grant.id,
      body: {
        shiftId,
        sequence: 1,
        remaining: 1,
        counts: [1],
        countConfirmed: true,
      },
    }),
    { code: "COUNT_MISMATCH" },
  );
  await call("manageStaff", {
    base,
    token: admin,
    id: cashier.id,
    body: { action: "REVOKE", reason: "Counter handset secured" },
  });
  const click = (p, name) => p.getByRole("button", { name, exact: true }).click();
  const recover = (p, path, name) =>
    interrupt(
      p,
      path,
      p.getByRole("button", { name, exact: true }),
      "Retry offline recovery action",
    );
  const signIn = async (id, password, code) => {
    const p = await browser.newPage();
    p.setDefaultTimeout(10000);
    p.on("dialog", (d) => d.accept("Matched original drawer record"));
    await p.goto(url);
    await p.getByLabel("Staff ID").fill(id);
    await p.getByLabel("Password").fill(password);
    if (code) await p.getByLabel("Authenticator code").fill(code(0));
    await click(p, "Sign in");
    await click(p, "Staff access");
    return p;
  };
  const a = await signIn("admin", users.admin);
  await a.getByLabel("Conflict stage").selectOption("READY");
  await a.getByText(/1 awaiting receipt or recovery .* 0 shown/).waitFor();
  await a.getByLabel("Conflict stage").selectOption("BLOCKED");
  await a.getByLabel("Find offline conflict").fill(grant.id.toUpperCase());
  await a.getByText(/Open .*COUNT_MISMATCH/).click();
  await a.getByText(/complete supervised recovery first/).waitFor();
  assert.equal(await a.getByRole("button", { name: "Record resolution" }).count(), 0);
  await a.getByLabel("Reason for escalation").fill("Independent drawer review needed");
  await recover(
    a,
    "admin/offline/conflicts/*/escalate",
    "Escalate for independent review",
  );
  await a.getByText(/Escalated by admin/).waitFor();
  await a.getByLabel("Conflict stage").selectOption("ESCALATED");
  await a.getByText(/Open .*Escalated .*COUNT_MISMATCH/).waitFor();
  await a.getByLabel(/Private recovery records/).fill("[]");
  await a.getByLabel(/BK6 remaining/).fill("2");
  await a.getByLabel(/₹20\.00 pieces/).fill("1");
  await a.getByLabel(/₹2\.00 pieces/).fill("1");
  await a.getByLabel(/Evidence reference/).fill("Cash and copies matched");
  await a.getByLabel(/Phone physically/).check();
  await a.getByLabel(/All receipts/).check();
  const recoveryId = await recover(
    a,
    "admin/offline/" + grant.id + "/recovery",
    "Submit for independent review",
  );
  await a.getByText("Independent review required").waitFor();
  assert.equal(
    await a.getByRole("button", { name: "Approve recovery and close drawer" }).count(),
    0,
  );
  await assert.rejects(
    call("decideRecovery", {
      base,
      token: admin,
      id: recoveryId,
      body: { approve: true, reason: "Check proposer boundary" },
    }),
    { code: "INDEPENDENT_REVIEW" },
  );
  const b = await signIn(reviewer.userId, reviewer.password, reviewer.code);
  await b.getByLabel(/Fresh authenticator/).fill(reviewer.code(1));
  await click(b, "Verify administrator session");
  await b.getByText(/Verified at/).waitFor();
  await b.route("**/api/v1/admin/offline", (route) => route.abort(), {
    times: 1,
  });
  await recover(
    b,
    "admin/recovery/" + recoveryId + "/decision",
    "Approve recovery and close drawer",
  );
  await b.getByText(/Offline recovery action saved/).waitFor();
  await click(b, "Refresh allocations and conflicts");
  await b.getByText("No outstanding allocations.").waitFor();
  await b.getByText(/Open .*COUNT_MISMATCH/).click();
  await b.getByText(/Independent drawer review needed/).waitFor();
  await b
    .getByLabel(/How were the receipt/)
    .fill("Verified both returned books and the counted cash");
  await b.getByLabel("Find offline conflict").fill("another-grant");
  await b.getByText(/1 ready for reconciliation .* 0 shown/).waitFor();
  await click(b, "Clear conflict filters");
  await b.getByText(/Open .*COUNT_MISMATCH/).click();
  assert.match(
    await b.getByLabel(/How were the receipt/).inputValue(),
    /both returned books/,
  );
  await recover(b, "admin/offline/conflicts/*/resolve", "Record resolution");
  await b.getByText(/Resolved .*COUNT_MISMATCH/).waitFor();
  await b.getByText(/Offline conflicts .0 open/).waitFor();
  await b.getByLabel("Conflict stage").selectOption("RESOLVED");
  await b.getByLabel("Find offline conflict").fill(shiftId);
  await b.getByText(/Resolved .*COUNT_MISMATCH/).waitFor();
  console.log("PASS conflict stage and reference filters preserve an unsent resolution");
  assert.equal(
    (await db.query("select reviewer from offline_resolutions")).rows[0].reviewer,
    reviewer.userId,
  );
  console.log(
    "PASS browser offline conflict blocked before reconciliation and resolved after independent recovery",
  );
  const { rows } = await db.query("select counted,closed from shifts where id=$1", [
    shiftId,
  ]);
  assert.equal(rows[0].counted, "2200");
  assert(rows[0].closed);
  console.log(
    "PASS interrupted escalation, proposal, two-administrator recovery and resolution, fresh authenticator and counted closure",
  );
  for (const p of [a, b]) {
    await click(p, "Administration");
    await p.getByText("Unverified counter UPI reports", { exact: true }).click();
    await click(p, "Refresh UPI reports");
    await p.getByText(/000123450009/).waitFor();
    if (p === a) {
      await p.getByLabel("Verified outcome", { exact: true }).selectOption("NO_DEBIT");
      await p
        .getByLabel("Independent evidence reference", { exact: true })
        .fill("BANK-SEARCH-001");
      await p
        .getByLabel("Report finding", { exact: true })
        .fill("Matched customer and statement records");
      await click(p, "Submit report for review");
      await p.getByText(/000123450009.*Awaiting review/).waitFor();
      await p.getByText("A different administrator must review your finding.").waitFor();
      assert.equal(
        await p
          .getByRole("button", { name: /^(Confirm|Decline) report resolution$/ })
          .count(),
        0,
      );
    } else {
      await click(p, "Confirm report resolution");
      await p.getByText("0 open reports · 0 shown").waitFor();
      await p.getByLabel("Include resolved reports").check();
      await p.getByText(/000123450009.*Resolved/).waitFor();
    }
  }
  assert.equal(
    (await db.query("select count(*) n from receipts where intent=$1", [reportId]))
      .rows[0].n,
    "0",
  );
  assert.equal(
    (await db.query("select count(*) n from journal where source=$1", [reportId])).rows[0]
      .n,
    "0",
  );
  assert.equal(
    (await db.query("select state from offline_grants where id=$1", [grant.id])).rows[0]
      .state,
    "CLOSED",
  );
  console.log(
    "PASS browser independent review of an offline UPI report after supervised recovery without a second payment",
  );
  const { token: control } = await call("login", {
    base,
    body: { userId: "controller", password: users.controller },
  });
  const drawer = async () =>
    (await call("cashDesk", { base, token: control })).counts.find(
      (row) => row.id === shiftId,
    );
  const ready = await drawer();
  assert.equal(ready.status, "READY");
  assert.deepEqual([Number(ready.expected), Number(ready.latest)], [2200, 2200]);
  assert.deepEqual(ready.unmatched, []);
  const sign = (token) =>
    call("signShift", {
      base,
      token,
      id: shiftId,
      version: ready.version,
      body: {
        verified: true,
        reason: "Verified recovered synthetic till against count and returned stock",
        proof: "OFFLINE-CHECK-42",
        variancePaise: 0,
      },
    });
  await assert.rejects(sign(admin), { code: "INDEPENDENT_REVIEW" });
  await sign(control);
  assert.equal((await drawer()).status, "SIGNED");
  await call("logout", { base, token: control, body: {} });
  console.log(
    "PASS the administrator who counted the drawer could not sign it. Independent sign-off matched ₹22 with no variance",
  );
} finally {
  await browser.close();
  await db.end();
}
