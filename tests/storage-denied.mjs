import { chromium } from "playwright-core";
import assert from "node:assert/strict";
assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  for (const mode of ["normal", "read-disabled", "write-disabled", "malformed"]) {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.name));
    await page.addInitScript((mode) => {
      const fail = () => {
        throw new DOMException("Storage unavailable", "QuotaExceededError");
      };
      if (mode === "malformed") {
        sessionStorage.setItem("nbbh:order", "invalid");
        sessionStorage.setItem("nbbh:familyOrders", JSON.stringify(["-".repeat(36), null, 5]));
      }
      if (mode === "read-disabled")
        Object.defineProperty(window, "sessionStorage", { get: fail });
      if (mode === "write-disabled") Storage.prototype.setItem = fail;
    }, mode);
    await page.goto("http://127.0.0.1:4102/collection?event=A");
    const cls = page.getByRole("combobox", {name:"Class",exact:true});
    const ready = await cls.waitFor({ timeout: 12000 }).then(
      () => true,
      () => false,
    );
    if (ready) {
      await cls.selectOption("5");
      await page.getByRole("combobox", {name:"Second language",exact:true}).selectOption("Hindi");
      await page
        .getByRole("button", { name: "Review quote", exact: true })
        .click();
      await page
        .getByText("Accept this quote and submit").first().waitFor({timeout:12000});
    }
    const item = {
      mode,
      ready,
      loading: await page.getByText("Loading…", { exact: true }).count(),
      errors,
      quote: await page.getByText("Accept this quote and submit").count(),
      restorePrompt: await page
        .getByText("Save your private restore secret")
        .count(),
    };
    console.log("BROWSER", JSON.stringify(item));
    assert.equal(ready, true);
    assert.equal(item.quote, 1);
    assert.equal(item.restorePrompt, 1);
    assert.deepEqual(errors, []);
    assert.equal(
      await page.getByText(/This browser cannot remember orders/).count(),
      mode.endsWith("-disabled") ? 1 : 0,
    );
    page.on("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Add another child" }).click();
    await cls.waitFor();
    assert.deepEqual(errors, []);
    await page.getByRole("button", { name: "Clear family session", exact: true }).click();
    await page.waitForURL("http://127.0.0.1:4102/");
    assert.equal(await page.evaluate(async () => (await fetch("/api/v1/guest/orders")).status), 401);
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
