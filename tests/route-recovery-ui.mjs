import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import { randomUUID, createHash } from "node:crypto";
import assert from "node:assert/strict";
import { call } from "../packages/api-client/index.ts";
import { interrupt } from "./interrupted-post.mjs";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const users = JSON.parse(readFileSync(".local/test/users.json"));
const base = "http://127.0.0.1:4100";
const root = randomUUID().slice(0, 8).toUpperCase();
const ref = (tag) => tag + "-" + root;
const reason = "Verified synthetic supporting documents";
async function session(userId) {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  return (op, body = {}, row = {}) =>
    call(op, { base, token, body, id: row.id, version: row.version });
}
const admin = await session("admin"),
  controller = await session("controller");
const debtor = "School-A",
  authority = ref("AGENT");
const evidence = (tag) => ({
  debtor,
  authority,
  representative: ref("REP"),
  issued: "2025-01-01",
  expires: "2099-12-31",
  issuer: "School office",
  reference: ref(tag),
  proof: ref(tag + "DOC"),
  reason,
  revision: 0,
  fingerprint: createHash("sha256").update(ref(tag)).digest("hex"),
});
const accept = async (op, body, review) => {
  const draft = await admin(op, body);
  await controller(
    review,
    { approve: true, reason, fingerprint: body.fingerprint },
    draft,
  );
};
await accept(
  "checkRepresentative",
  { ...evidence("ID"), displayName: "Synthetic agent", disabled: false },
  "reviewRouteCheck",
);
await accept(
  "proposeRouteTerms",
  {
    ...evidence("AGR"),
    methods: ["REMIT", "SETOFF"],
    publishers: ["P6", "P7"],
  },
  "reviewRouteTerms",
);
const invoice = await controller(
  "tradeConfirm",
  {},
  await admin("tradeDraft", {
    debtor,
    authority,
    reference: ref("INV"),
    proof: ref("POD"),
    channel: "ROUTED",
    dueDate: "2030-01-01",
    lines: ["BK5", "BK6"].map((skuId) => ({
      skuId,
      quantity: 1,
      unitPaise: 10000,
      costPaise: 7000,
    })),
  }),
);
let current = invoice;
async function report(kind, amountPaise, tag, extra = {}) {
  const row = await admin(
    "collection",
    {
      kind,
      amountPaise,
      reference: ref(tag),
      proof: ref("PROOF" + tag),
      ...extra,
    },
    current,
  );
  current = await controller("verifyCollection", {}, row);
  return row;
}
const first = await report("COLLECT", 9000, "FIRST");
const second = await report("COLLECT", 3000, "SECOND");
await report("REMIT", 4000, "REMIT");
const offset = await report("SETOFF", 7000, "OFFSET", {
  agreement: ref("AGR"),
  allocations: [
    { publisher: "P6", amountPaise: 4500 },
    { publisher: "P7", amountPaise: 2500 },
  ],
});
const desk = () => admin("collectionDesk");
const view = async (row) => (await desk()).items.find((x) => x.id === row.id);
const request = (row, amountPaise, tag) =>
  admin(
    "reverseCollection",
    { amountPaise, reason, reference: ref(tag), proof: ref(tag + "REV") },
    row,
  );
await assert.rejects(request(first, 1001, "OVER"), {
  code: "REVERSE_REMITTANCE_FIRST",
});
assert.equal(
  (await view(first)).available,
  1000,
  "After remittance and set-off only ₹10 remains in custody",
);
const attempts = await Promise.allSettled([
  request(first, 800, "TRYA"),
  request(second, 800, "TRYB"),
]);
assert.equal(
  attempts.filter((a) => a.status === "fulfilled").length,
  1,
  "Two receipts share one custody balance",
);
assert.equal(
  attempts.find((a) => a.status === "rejected").reason.code,
  "REVERSE_REMITTANCE_FIRST",
);
const pending = attempts.find((a) => a.status === "fulfilled").value;
assert.equal((await view(first)).available, 200);
assert.equal((await view(second)).available, 200);
await controller(
  "reviewCollectionReversal",
  { approve: false, reason },
  pending,
);
assert.equal((await view(first)).available, 1000);
console.log(
  "PASS different receipts share the same remaining custody and a declined request releases it",
);

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const button = (p, name) => p.getByRole("button", { name, exact: true });
const recover = (p, path, trigger) =>
  interrupt(p, path, trigger, "Retry collection action");
async function history(userId) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(20000);
  await page.goto("http://127.0.0.1:4101");
  await page.getByLabel("Staff ID").fill(userId);
  await page.getByLabel("Password").fill(users[userId]);
  await button(page, "Sign in").click();
  await button(page, "Trade").click();
  await page
    .getByText("Collection history and reversals", { exact: true })
    .click();
  await page.getByText("Reverse " + ref("OFFSET"), { exact: true }).waitFor();
  return page;
}
try {
  const maker = await history("admin");
  const source = maker
    .getByText("Reverse " + ref("FIRST"), { exact: true })
    .locator("..");
  assert.equal(
    await source.getByLabel("Reversal amount INR").getAttribute("max"),
    "10",
  );
  const panel = maker
    .getByText("Reverse " + ref("OFFSET"), { exact: true })
    .locator("..");
  await panel.locator("summary").click();
  for (const [name, value] of Object.entries({
    amount: "20",
    reference: ref("RESTORE"),
    proof: ref("CHECK"),
    reason,
    "offset.P6": "15",
    "offset.P7": "5",
  }))
    await panel.locator('[name="' + name + '"]').fill(value);
  const undo = await recover(
    maker,
    "collections/" + offset.id + "/reversals",
    button(panel, "Submit collection reversal"),
  );
  await maker.getByText(new RegExp(ref("RESTORE") + ".*PENDING")).waitFor();
  assert.equal(await button(maker, "Approve " + ref("RESTORE")).count(), 0);
  const reviewer = await history("controller");
  await reviewer.getByLabel("Review reversal " + ref("RESTORE")).fill(reason);
  await reviewer.route(
    "**/api/v1/collections/history",
    (route) => route.abort(),
    { times: 1 },
  );
  await recover(
    reviewer,
    "collection-reversals/" + undo + "/decision",
    button(reviewer, "Approve " + ref("RESTORE")),
  );
  await reviewer
    .getByRole("alert")
    .filter({ hasText: /collection action saved/i })
    .waitFor();
  await button(reviewer, "Refresh collections").click();
  await reviewer.getByText(new RegExp(ref("RESTORE") + ".*APPROVED")).waitFor();
  const results = await desk();
  assert.equal(
    results.changes.filter((row) => row.id === undo && row.state === "APPROVED")
      .length,
    1,
  );
  assert.equal((await view(first)).available, 3000);
  assert.equal((await view(offset)).remaining, 5000);
  const balances = (await admin("routeAgreements")).balances
    .filter((row) => row.invoice === ref("INV"))
    .sort((a, b) => a.publisher.localeCompare(b.publisher));
  assert.deepEqual(
    balances.map((row) => [row.publisher, row.applied, row.remaining]),
    [
      ["P6", 3000, 4000],
      ["P7", 2000, 5000],
    ],
  );
  console.log(
    "PASS one reviewed set-off reversal after two lost confirmations and a failed readback, ₹30 custody and correct publisher balances",
  );
  const live = async () =>
    (await admin("tradeList")).items.find((row) => row.id === invoice.id);
  const instrument = await admin(
    "collection",
    {
      kind: "COLLECT",
      amountPaise: 3000,
      reference: ref("UNCLEAR"),
      proof: ref("ADVICE"),
    },
    await live(),
  );
  const dispute = await admin(
    "disputeRoute",
    { reference: ref("HOLD"), proof: ref("CASE"), reason },
    await live(),
  );
  await assert.rejects(controller("verifyCollection", {}, instrument), {
    code: "ROUTE_DISPUTED",
  });
  await button(reviewer, "Refresh collections").click();
  const findings = reviewer.getByLabel("Findings for " + ref("HOLD"));
  await findings.fill(reason);
  await findings
    .locator("xpath=ancestor::form")
    .getByLabel("Resolution proof")
    .fill(ref("RESOLUTION"));
  await recover(
    reviewer,
    "trade/disputes/" + dispute.id + "/resolution",
    button(reviewer, "Resolve " + ref("HOLD")),
  );
  await reviewer.getByText(new RegExp(ref("HOLD") + ".*Resolved")).waitFor();
  await reviewer
    .getByLabel("Reason for declining " + ref("UNCLEAR"))
    .fill("Unconfirmed synthetic advice");
  await recover(
    reviewer,
    "collections/" + instrument.id + "/decline",
    button(reviewer, "Decline instrument " + ref("UNCLEAR")),
  );
  await reviewer.getByText(new RegExp(ref("UNCLEAR") + ".*DECLINED")).waitFor();
  await assert.rejects(controller("verifyCollection", {}, instrument), {
    code: "COLLECTION_DECLINED",
  });
  const unchanged = await live();
  assert.deepEqual(
    [Number(unchanged.custody), Number(unchanged.outstanding)],
    [3000, 8000],
  );
  console.log(
    "PASS interrupted independent resolution and instrument decline kept custody and debt unchanged",
  );
} finally {
  await browser.close();
}
