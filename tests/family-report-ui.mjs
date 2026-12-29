// Runs immediately after family-report.mjs against the same disposable school.
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { checkFamilyReceipt } from "./family-receipt.mjs";
assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const users = JSON.parse(readFileSync(".local/test/users.json"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(15000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const download = async (name) => {
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      click(name),
    ]);
    return readFileSync(await file.path());
  };
  const fits = async () =>
    assert(
      await page
        .locator(".familyJourney")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
  await page.goto("http://127.0.0.1:4101");
  await page.getByLabel("Staff ID").fill("admin");
  await page.getByLabel("Password").fill(users.admin);
  await click("Sign in");
  await button("Family bookshop").waitFor();
  const writes = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") writes.push(r.url());
  });
  await click("Family pickup replay");
  await page.getByText(/Required set ₹800/).waitFor();
  await click("Next");
  await page.locator(".familyScene h3").getByText("Quote").waitFor();
  await click("Play");
  await click("Pause");
  await page.getByLabel("Replay stage").selectOption("7");
  await page.getByText(/Received ₹1,500.00 · Change ₹300.00/).waitFor();
  await click("Final report");
  await page.getByText("Training reconciliation", { exact: true }).waitFor();
  await fits();
  const link = (name) => page.getByRole("link", { name, exact: true });
  const save = link("Download receipt PDF");
  const open = link("Open receipt PDF");
  assert.equal(await save.count(), 0);
  assert.equal(await open.count(), 0);
  assert.equal(JSON.parse(await download("Download report")).mode, "Training");
  await click("Family bookshop");
  await page.getByLabel("School for bookshop").selectOption("A");
  await click("Orders & reconciliation");
  await page.getByLabel("Class filter").fill("6");
  await page
    .getByRole("combobox", { name: "Order status" })
    .selectOption("collected");
  await click("Find orders");
  await click("View order");
  await page.getByText("Order reconciliation", { exact: true }).waitFor();
  await fits();
  const summary = JSON.parse(await download("Download report"));
  assert.equal(summary.mode, "ERP");
  assert.equal(summary.result, "Reconciled");
  assert.equal(summary.returns[0].reconciliation,"Match");
  assert.equal(summary.returns[0].cashPaise,-50000);
  await page.getByText("Returns after collection",{exact:true}).waitFor();
  const final=page.locator(".familyFinal");
  for(const [lang,title,credit] of [["hi","आदेश मिलान","माल वापसी जमा"],["bn","অর্ডার মিল","পণ্য ফেরত ক্রেডিট"]]){
    await final.getByLabel("Print language").selectOption(lang);
    await final.getByText(title,{exact:true}).waitFor();
    await final.getByText(credit,{exact:true}).waitFor();
    const quoteCheck=lang==="hi"?"स्वीकृत मूल्य प्रस्ताव":"গৃহীত দরপত্র";
    await final.getByText(quoteCheck,{exact:true}).waitFor();
    assert.equal(await final.getByText("Accepted quote",{exact:true}).count(),0);
    assert.equal(await final.getByText("SIGNED",{exact:true}).count(),0);
    assert.ok((await save.getAttribute("href")).endsWith("&lang="+lang));
    await fits();
    await page.emulateMedia({media:"print"});
    assert.ok(await final.getByText(title,{exact:true}).isVisible());
    assert.ok(await final.getByText(credit,{exact:true}).isVisible());
    assert.ok(await final.getByText(quoteCheck,{exact:true}).isVisible());
    await page.emulateMedia({media:"screen"});
  }
  await final.getByLabel("Print language").selectOption("en");
  assert.equal(summary.receipt.change, 30000);
  assert.equal(summary.history.filter((s) => s.op === "handover").length, 2);
  const url = new URL(
    "/api/v1/receipts/" + summary.receipt.id + "/pdf",
    page.url(),
  );
  const filename = "receipt-" + summary.invoice.number + ".pdf";
  assert.equal(await open.getAttribute("href"), url.pathname);
  assert.equal(await open.getAttribute("target"), "_blank");
  assert.equal(await save.getAttribute("href"), url.pathname + "?download=1");
  for (const mode of ["inline", "attachment"]) {
    if (mode === "attachment") url.searchParams.set("download", "1");
    const response = await page.request.get(url.href, { timeout: 8000 });
    assert.equal(response.status(), 200);
    const headers = response.headers();
    const bytes = await response.body();
    assert.equal(
      headers["content-disposition"],
      mode + '; filename="' + filename + '"',
    );
    assert.match(headers["content-type"], /^application\/pdf/);
    assert.match(headers["cache-control"], /no-store/);
    assert.equal(Number(headers["content-length"]), bytes.length);
    checkFamilyReceipt(bytes, summary.receipt.id);
  }
  // The printed sheet is mostly empty. A full-width but uncropped sheet would
  // still make the amount too small to read on a phone.
  await open.click();
  const preview = page.getByRole("dialog", { name: "Receipt preview" });
  const canvas = preview.locator("canvas");
  await canvas.waitFor({ state: "visible" });
  assert.equal(
    await preview.getByText("Open original").getAttribute("href"),
    url.pathname,
  );
  assert.equal(
    await link("Download PDF").getAttribute("href"),
    url.pathname + "?download=1",
  );
  for (const [width, height] of [
    [390, 844],
    [540, 597],
    [1280, 800],
    [320, 640],
  ]) {
    await page.setViewportSize({ width, height });
    const box = await canvas.boundingBox();
    const ratio = await canvas.evaluate((el) => el.width / el.height);
    assert(
      box.width >=
        Math.min(width - 56, Math.max(340, (height - 210) * ratio), 490),
      `receipt should fill the available space at ${width} × ${height}`,
    );
    assert(
      await canvas.evaluate(
        (el) => el.clientHeight <= el.parentElement.clientHeight + 1,
      ),
      `the receipt total should be visible without scrolling at ${width} × ${height} (sheet ${box.width} × ${box.height})`,
    );
    assert(
      await preview.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
    assert(
      await canvas.evaluate(
        (el) =>
          el.parentElement.scrollWidth <= el.parentElement.clientWidth + 1,
      ),
    );
  }
  await page.setViewportSize({ width: 390, height: 844 });
  assert(
    await canvas.evaluate((el) => {
      const { width, height } = el;
      const pixels = el.getContext("2d").getImageData(0, 0, width, height).data;
      // Prove that ink spans the preview, not just the top-left of a white page.
      const ink = new Set();
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] < 150) ink.add((i / 4) % width);
      }
      return ink.size > width * 0.65;
    }),
  );
  const fitted = (await canvas.boundingBox()).width;
  await click("Zoom in");
  assert((await canvas.boundingBox()).width > fitted);
  await click("Fit width");
  assert.equal((await canvas.boundingBox()).width, fitted);
  await click("Text view");
  const receiptText = (await preview.locator("pre").innerText()).replace(
    /\s+/g,
    " ",
  );
  for (const line of [
    summary.receipt.id,
    "Tendered CASH INR 1500.00",
    "Change returned INR 300.00",
    "Total INR 1200.00",
  ]) {
    assert(receiptText.includes(line), line);
  }
  await click("PDF view");
  await canvas.waitFor({ state: "visible" });
  await page.keyboard.press("Escape");
  await preview.waitFor({ state: "detached" });
  assert(await open.evaluate((el) => document.activeElement === el));
  const inline = new URL(url.pathname, page.url()).href;
  await page.route(inline, (route) => route.fulfill({ status: 403 }), {
    times: 1,
  });
  await open.click();
  await preview.getByRole("alert").waitFor();
  assert.equal(await canvas.count(), 0);
  await click("Retry");
  await canvas.waitFor({ state: "visible" });
  await click("Close preview");
  await preview.waitFor({ state: "detached" });
  console.log(
    "PASS responsive receipt preview, zoom, change, retry and dismissal",
  );
  const [downloaded] = await Promise.all([
    page.waitForEvent("download", { timeout: 8000 }),
    save.click(),
  ]);
  assert.equal(downloaded.url(), url.href);
  assert.equal(downloaded.suggestedFilename(), filename);
  assert.equal(await downloaded.failure(), null);
  checkFamilyReceipt(readFileSync(await downloaded.path()), summary.receipt.id);
  await page.getByText("Order reconciliation", { exact: true }).waitFor();
  await click("Replay from start");
  await click("Pause");
  await click("Final report");
  await click("Back to orders");
  await button("View order").waitFor();
  assert.deepEqual(writes, []);
  console.log(
    "PASS mobile family replay, live register, downloads and read-only navigation",
  );
} finally {
  await browser.close();
}
