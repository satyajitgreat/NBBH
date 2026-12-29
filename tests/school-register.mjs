import { chromium } from "playwright-core";
import fs from "node:fs";
import assert from "node:assert/strict";
if (process.env.APP_ENV !== "test") throw Error("isolated test only");
const users = JSON.parse(fs.readFileSync(".local/test/users.json"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const click = (p, name) => p.getByRole("button", { name, exact: true }).click();
async function sign(id) {
  const p = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  p.setDefaultTimeout(10000);
  await p.goto("http://127.0.0.1:4101");
  await p.getByLabel("Staff ID").fill(id);
  await p.getByLabel("Password").fill(users[id]);
  await click(p, "Sign in");
  await p.getByText("Sign out").waitFor();
  return p;
}

import { call } from "../packages/api-client/index.ts";
import { randomUUID } from "node:crypto";
import Excel from "exceljs";
const base = "http://127.0.0.1:4100";
async function login(userId) {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  return (op, body, opts = {}) => call(op, { base, token, body, ...opts });
}
try {
  const desk = await login("admin"),
    school = await login("school");
  const me = await school("me");
  const { shiftId } = await school("openShift", {
    deviceId: me.deviceId,
    locationId: "A",
    openingCashPaise: 0,
  });
  const saleIntentId = randomUUID();
  const q = await school("quote", {
    saleIntentId,
    shiftId,
    cartRevision: 1,
    fulfilmentMode: "IMMEDIATE",
    groups: [
      {
        groupId: "G1",
        items: [{ skuId: "BK3", quantity: 1, disposition: "HAND_OVER" }],
      },
    ],
  });
  await school(
    "checkout",
    {
      saleIntentId,
      shiftId,
      quoteId: q.quoteId,
      handoverConfirmed: true,
      tenders: [{ kind: "CASH", amountPaise: q.totalPaise }],
    },
    { version: q.version },
  );
  await assert.rejects(school("schoolRegister"), { status: 403 });
  await assert.rejects(school("schoolExcel"), { status: 403 });
  await assert.rejects(
    desk("schoolRegister", undefined, {
      query: { start: "2026-06-10", end: "2026-06-09" },
    }),
    { status: 422 },
  );
  const data = await desk("schoolRegister", undefined, {
    query: { location: "A" },
  });
  assert.equal(data.days.length, 1);
  const day = data.days[0].day;
  assert.equal(data.days[0].cash, q.totalPaise);
  assert.equal(data.days[0].loose, 1);
  const a = await sign("admin");
  await a.getByText("School register", { exact: true }).click();
  await a.getByText("Selected activity", { exact: true }).waitFor();
  await a.getByRole("combobox", { name: /School event/ }).selectOption("A");
  await a.getByLabel("From date (IST)").fill(day);
  await a.getByLabel("Through date (IST)").fill(day);
  await click(a, "Load school register");
  const [download] = await Promise.all([
    a.waitForEvent("download"),
    a.getByText("Download school register", { exact: true }).click(),
  ]);
  const scope = new URL(download.url()).searchParams;
  assert.equal(scope.get("location"), "A");
  assert.equal(scope.get("start"), day);
  assert.equal(scope.get("end"), day);
  const book = new Excel.Workbook();
  await book.xlsx.readFile(await download.path());
  assert.equal(
    book.getWorksheet("Daily activity").getCell("F2").value,
    q.totalPaise / 100,
  );
  assert.equal(book.getWorksheet("Scope").getCell("B2").value, day);
  assert.equal(book.getWorksheet("Standalone items").rowCount, 2);
  assert.equal(book.getWorksheet("Drawer control"), undefined);
  console.log(
    "PASS browser school and date filter, physical sale, XLSX scope and role separation",
  );
  await a.getByLabel("From date (IST)").fill("2010-01-01");
  await a.getByLabel("Through date (IST)").fill("2010-01-02");
  await click(a, "Load school register");
  await a.getByText("No activity for these filters.").waitFor();
  console.log(
    "PASS browser empty range excludes out-of-period school receipts",
  );
} finally {
  await browser.close();
}
