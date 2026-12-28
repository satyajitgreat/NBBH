import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { call } from "../packages/api-client/index.ts";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const users = JSON.parse(readFileSync(".local/test/users.json"));
const base = "http://127.0.0.1:4100";
const debtor = "School-A";
const prefix = randomUUID().slice(0, 8).toUpperCase();
const reason = "Verified synthetic settlement";
async function session(userId) {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  return (op, body = {}, row = {}) =>
    call(op, { base, token, body, id: row.id, version: row.version });
}
const admin = await session("admin");
const controller = await session("controller");
const post = (row) =>
  controller("reviewSettlement", { approve: true, reason }, row);
const split = (invoice, amountPaise) => ({
  invoiceId: invoice.id,
  amountPaise,
});
const receipt = async (tag, amountPaise, allocations) =>
  post(
    await admin("customerReceipt", {
      debtor,
      amountPaise,
      allocations,
      reason,
      reference: prefix + tag,
      proof: "BANK-" + prefix + tag,
    }),
  );
async function invoice(tag) {
  const reference = prefix + tag;
  const draft = await admin("tradeDraft", {
    debtor,
    channel: "ROUTED",
    authority: "NONE",
    dueDate: "2025-01-01",
    reference,
    proof: "POD-" + reference,
    lines: [{ skuId: "BK1", quantity: 1, unitPaise: 10000, costPaise: 7000 }],
  });
  await controller("tradeConfirm", {}, draft);
  return { id: draft.id, reference };
}
const first = await invoice("-ONE");
const second = await invoice("-TWO");
const advance = await receipt("-ADV", 10000, []);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(15000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const label = (name) => page.getByLabel(name);
  const input = (doc) => label(new RegExp("Apply to " + doc.reference));
  const submit = button("Submit for settlement review");
  const refresh = async (reference, state = "POSTED") => {
    await button("Refresh customer balances").click();
    await page
      .getByText(new RegExp(reference + ".*" + state))
      .first()
      .waitFor();
    await page
      .getByRole("button", {
        name: "Refresh customer balances",
        exact: true,
        disabled: false,
      })
      .waitFor();
  };
  await page.goto("http://127.0.0.1:4101");
  await label("Staff ID").fill("admin");
  await label("Password").fill(users.admin);
  await button("Sign in").click();
  await button("Trade").click();
  await page
    .getByText("Customer receipts and credit notes", { exact: true })
    .click();
  await label("Settlement account").selectOption(debtor);
  const writes = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      request.url().includes("customer-settlements")
    )
      writes.push(request.postDataJSON());
  });
  await label("Bank transaction reference").fill(prefix + "-DRAFT");
  await label("Settlement evidence ID").fill("BANK-EVIDENCE");
  await label("Internal settlement reason").fill(reason);
  await label("Amount received (INR)").fill("150");
  await input(first).fill("100");
  await input(second).fill("50");
  const third = await invoice("-THREE");
  await receipt("-OTHER", 1000, [split(third, 1000)]);
  await refresh(prefix + "-OTHER");
  assert.ok(
    await submit.isEnabled(),
    "Unrelated payment must not invalidate the draft",
  );
  assert.equal(await input(first).inputValue(), "100");
  await receipt("-PAID", 10000, [split(first, 10000)]);
  await refresh(prefix + "-PAID");
  assert.equal(await input(first).count(), 0);
  assert.ok(
    await submit.isDisabled(),
    "Do not silently convert ₹100 into an unapplied payment",
  );
  const notice = page.getByRole("alert").filter({ hasText: first.reference });
  await notice.waitFor();
  assert.match(await notice.innerText(), /100\.00/);
  await button("Clear changed allocations").click();
  assert.equal(await input(second).inputValue(), "50");
  assert.equal(await label("Amount received (INR)").inputValue(), "150");
  assert.equal(
    await label("Bank transaction reference").inputValue(),
    prefix + "-DRAFT",
  );
  await receipt("-PART", 1000, [split(second, 1000)]);
  await refresh(prefix + "-PART");
  assert.ok(
    await submit.isDisabled(),
    "Changed exposure needs review even if the amount still fits",
  );
  await button("Clear changed allocations").click();
  assert.equal(await input(second).inputValue(), "");
  assert.equal(writes.length, 0);
  await input(second).fill("90");
  await input(third).fill("60");
  await submit.click();
  await page.getByText(new RegExp(prefix + "-DRAFT.*PENDING")).waitFor();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].amountPaise, 15000);
  assert.deepEqual(
    writes[0].allocations.sort((a, b) => b.amountPaise - a.amountPaise),
    [split(second, 9000), split(third, 6000)],
  );
  const draft = (await admin("settlementDesk")).items.find(
    (d) => d.reference === prefix + "-DRAFT",
  );
  await post(draft);
  await refresh(prefix + "-DRAFT");
  console.log(
    "PASS concurrent full and partial payments protect the draft and preserve unrelated entries",
  );

  await label("Document type").selectOption("APPLY");
  await label("Available document").selectOption(advance.id);
  await label("Allocation reference").fill(prefix + "-APPLY");
  await input(third).fill("10");
  await post(
    await admin(
      "applyCustomerBalance",
      {
        reference: prefix + "-USE",
        reason,
        allocations: [split(third, 1000)],
      },
      advance,
    ),
  );
  await refresh(prefix + "-USE");
  assert.ok(await submit.isDisabled());
  await page
    .getByRole("alert")
    .filter({ hasText: prefix + "-ADV" })
    .waitFor();
  await button("Review updated document").click();
  assert.equal(await input(third).inputValue(), "");
  assert.equal(
    await label("Allocation reference").inputValue(),
    prefix + "-APPLY",
  );
  await label("Document type").selectOption("NOTE");
  await label("Adjusted invoice").selectOption(third.id);
  await label(/Credit BK1/).fill("15");
  await receipt("-REDUCE", 1000, [split(third, 1000)]);
  await refresh(prefix + "-REDUCE");
  assert.ok(
    await submit.isDisabled(),
    "A changed debt can turn a note into customer credit",
  );
  await button("Review updated document").click();
  assert.equal(await label(/Credit BK1/).inputValue(), "");
  assert.equal(writes.length, 1);
  console.log(
    "PASS changed advances and invoice credit notes require a fresh allocation decision",
  );

  // A concurrent allocation can change the available credit even if a refund
  // still fits. Do not silently approve the revised source on refresh.
  await page
    .getByText("Returns, refunds and reversals", { exact: true })
    .click();
  const original = label("Original transaction");
  const mode = page.getByRole("combobox", {
    name: "Customer action",
    exact: true,
  });
  const action = button("Submit customer action");
  const review = button("Review updated transaction");
  const live = async (id) =>
    (await admin("settlementDesk")).items.find((d) => d.id === id);
  async function useCredit(suffix, amountPaise) {
    await post(
      await admin(
        "applyCustomerBalance",
        {
          reference: prefix + suffix,
          reason,
          allocations: [split(third, amountPaise)],
        },
        await live(advance.id),
      ),
    );
    await refresh(prefix + suffix);
  }
  await mode.selectOption("REFUND");
  await original.selectOption(advance.id);
  await label("Refund amount (INR)").fill("20");
  const unused = await receipt("-UNCHANGED", 500, []);
  await refresh(prefix + "-UNCHANGED");
  assert.equal(await label("Refund amount (INR)").inputValue(), "20");
  assert.ok(await action.isEnabled());
  await useCredit("-NEXT", 500);
  assert.ok(
    await action.isDisabled(),
    "A changed refund source needs a fresh review",
  );
  await review.click();
  assert.equal(await label("Refund amount (INR)").inputValue(), "");
  await mode.selectOption("REVERSE");
  // Linked applications block reversal even though the original receipt is posted.
  await assert.rejects(
    admin(
      "requestSettlementReversal",
      {
        reference: prefix + "-BLOCKED",
        proof: prefix + "-TEST",
        reason,
        amountPaise: 100,
      },
      await live(advance.id),
    ),
    { code: "BALANCE_ALREADY_USED" },
  );
  const blocked = original.locator('option[value="' + advance.id + '"]');
  assert.ok(
    await blocked.isDisabled(),
    "Disable a document with a posted application",
  );
  assert.match(await blocked.innerText(), /application/i);
  const applied = (await admin("settlementDesk")).items.filter(
    (d) => d.source === prefix + "-ADV" && d.state === "POSTED",
  );
  assert.equal(applied.length, 2);
  for (const doc of applied) {
    const reference = "UNDO-" + doc.reference;
    const undo = await admin(
      "requestSettlementReversal",
      { reference, proof: "CHECK-" + doc.reference, reason },
      doc,
    );
    await controller("reviewCustomerAction", { approve: true, reason }, undo);
    await refresh(reference);
  }
  assert.ok(
    await blocked.isEnabled(),
    "Only unreversed applications block the original",
  );
  await original.selectOption(advance.id);
  await label("Principal to reverse (INR)").fill("25");
  const payout = await admin(
    "requestDisbursement",
    {
      reference: prefix + "-REFUND",
      proof: prefix + "-CHECK",
      reason,
      amountPaise: 1000,
    },
    await live(advance.id),
  );
  const authorized = await controller(
    "reviewCustomerAction",
    { approve: true, reason },
    payout,
  );
  await refresh(prefix + "-REFUND", "AUTHORIZED");
  assert.ok(await action.isDisabled());
  await page
    .getByRole("alert")
    .filter({ hasText: /refund/i })
    .waitFor();
  assert.equal(await label("Principal to reverse (INR)").inputValue(), "25");
  assert.ok(await blocked.isDisabled());
  await admin(
    "finishCustomerRefund",
    { paid: false, reference: prefix + "-VOID", reason },
    authorized,
  );
  await refresh(prefix + "-REFUND", "CANCELLED");
  assert.ok(await blocked.isEnabled());
  assert.ok(
    await action.isDisabled(),
    "Recheck after cancellation even if the balance was restored",
  );
  await review.click();
  assert.equal(await label("Principal to reverse (INR)").inputValue(), "100");
  assert.ok(await action.isEnabled());
  const updated = (await admin("tradeList")).items.find(
    (d) => d.id === third.id,
  );
  await post(
    await admin(
      "customerCreditNote",
      {
        reference: prefix + "-CREDIT",
        reason,
        proof: prefix + "-ISSUE",
        lines: [{ skuId: "BK1", amountPaise: 250 }],
      },
      updated,
    ),
  );
  await refresh(prefix + "-CREDIT");
  const linked = original.locator('option[value="' + draft.id + '"]');
  assert.ok(await linked.isDisabled());
  assert.match(await linked.innerText(), /credit note/i);
  assert.ok(
    await action.isEnabled(),
    "A credit on another receipt does not block this one",
  );
  console.log(
    "PASS linked applications, cancelled authorizations and invoice credits update reversal eligibility",
  );
  await original.selectOption(unused.id);
  await label("Principal to reverse (INR)").fill("2");
  const reversal = await admin(
    "requestSettlementReversal",
    {
      reference: prefix + "-ANOTHER",
      reason,
      proof: prefix + "-REV",
      amountPaise: 100,
    },
    await live(unused.id),
  );
  await controller("reviewCustomerAction", { approve: true, reason }, reversal);
  await refresh(prefix + "-ANOTHER");
  assert.ok(
    await action.isDisabled(),
    "Reversal principal changed after a partial reversal",
  );
  await review.click();
  assert.equal(await label("Principal to reverse (INR)").inputValue(), "4");
  assert.match(await original.locator("option:checked").innerText(), /4\.00/);
  console.log(
    "PASS unrelated receipt preserved a refund draft and changed credit blocked refund and reversal",
  );

  const warehouse = await session("warehouse");
  // The preceding wholesale credit exception deliberately exhausts Bookseller-A.
  const lines = ["BK61", "BK62"].map((skuId) => ({
    skuId,
    quantity: 1,
    unitPaise: 10000,
    costPaise: 7000,
  }));
  for (const { skuId } of lines)
    await warehouse("receive", {
      reference: prefix + "-" + skuId,
      skuId,
      quantity: 1,
    });
  const sale = await controller(
    "tradeConfirm",
    {},
    await admin("tradeDraft", {
      debtor,
      channel: "SCHOOL",
      authority: "NONE",
      dueDate: "2025-01-01",
      reference: prefix + "-SALE",
      proof: prefix + "-DELIVERED",
      lines,
    }),
  );
  await refresh(prefix + "-ANOTHER");
  await label("Settlement account").selectOption("");
  await label("Settlement account").selectOption(debtor);
  await page
    .getByText("Returns, refunds and reversals", { exact: true })
    .click();
  await original.selectOption(sale.id);
  await label("Received BK61").fill("1");
  await label("Received BK62").fill("1");
  await label("Damaged BK62").fill("1");
  await label("Action reference").fill(prefix + "-RMA");
  async function acceptReturn(skuId) {
    const current = (await admin("tradeList")).items.find(
      (t) => t.id === sale.id,
    );
    const row = await admin(
      "receiveCustomerReturn",
      {
        reference: prefix + "-RET-" + skuId,
        reason,
        proof: prefix + "-PROOF-" + skuId,
        lines: [{ skuId, quantity: 1, damaged: 0 }],
      },
      current,
    );
    if (skuId === "BK61") {
      await assert.rejects(
        admin(
          "receiveCustomerReturn",
          {
            reference: prefix + "-DUPLICATE",
            proof: prefix + "-DUPLICATE",
            reason,
            lines: [{ skuId, quantity: 1, damaged: 0 }],
          },
          current,
        ),
        { code: "INSPECTION_PENDING" },
      );
      await refresh(prefix + "-RET-" + skuId, "PENDING");
      assert.ok(
        await action.isDisabled(),
        "Pending inspection must prevent a second return",
      );
      await page
        .getByRole("alert")
        .filter({ hasText: /pending inspection/i })
        .waitFor();
      assert.equal(await label("Damaged BK62").inputValue(), "1");
    }
    await controller("reviewCustomerAction", { approve: true, reason }, row);
    await refresh(prefix + "-RET-" + skuId);
  }
  await acceptReturn("BK61");
  assert.ok(
    await action.isDisabled(),
    "Do not drop a received title and submit only the other one",
  );
  assert.equal(await label("Damaged BK62").inputValue(), "1");
  await page
    .getByRole("alert")
    .filter({ hasText: prefix + "-SALE" })
    .waitFor();
  await review.click();
  assert.equal(await label("Received BK61").count(), 0);
  assert.equal(await label("Received BK62").inputValue(), "0");
  assert.equal(await label("Damaged BK62").inputValue(), "0");
  await acceptReturn("BK62");
  assert.ok(await action.isDisabled());
  await page
    .getByRole("alert")
    .filter({ hasText: /no longer available/ })
    .waitFor();
  await button("Clear unavailable transaction").click();
  assert.equal(await action.count(), 0);
  await mode.selectOption("REVERSE");
  const physicalCredit = (await admin("settlementDesk")).items.find(
    (d) => d.invoice === prefix + "-SALE",
  );
  const physicalOption = original.locator(
    'option[value="' + physicalCredit.id + '"]',
  );
  assert.ok(await physicalOption.isDisabled());
  assert.match(await physicalOption.innerText(), /physical return/i);
  assert.equal(writes.length, 1);
  console.log(
    "PASS a two-title return needs a recount after a concurrent credit and closes after final credit",
  );
} finally {
  await browser.close();
}
