import { mockApiReply } from "./mock-api-reply.mjs";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 780 } });
  page.setDefaultTimeout(18000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const lists = [
    ["LKG", "Primer", 11000],
    ["5", "Geometry", 21000],
    ["8", "Science", 31000],
  ].map(([classLabel, title, pricePaise], n) => ({
    recipeId: "SET-" + classLabel,
    recipeVersion: 2,
    classLabel,
    academicYear: "2026-27",
    items: [
      { skuId: "SKU-" + n, title, quantity: 1, pricePaise },
      {
        skuId: "EXTRA-" + n,
        title: title + " notebook",
        quantity: 1,
        pricePaise: 4000,
        optional: true,
      },
    ],
  }));
  const id = randomUUID(),
    quoteId = randomUUID();
  let order = {
    id,
    eventId: "A",
    version: 1,
    state: "DRAFT",
    cashDue: false,
    packed: false,
    createdAt: new Date().toISOString(),
  };
  const otherId = randomUUID();
  const writes = [],
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/v1/**", (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname.split("/api/v1/")[1];
    const ok = (json) => route.fulfill({ json: mockApiReply(route, json) });
    if (req.method() === "POST")
      writes.push({ path, body: req.postDataJSON() });
    if (path === "public/events")
      return ok({ items: [{ id: "A", name: "Practice School" }] });
    if (path === "public/events/A/catalogue") return ok({ items: lists });
    if (path === "guest/orders")
      return ok(
        req.method() === "POST"
          ? order
          : {
              items: [
                {
                  id,
                  school: "Practice School",
                  classLabel: "LKG + 5 + 8",
                  state: "SUBMITTED",
                  createdAt: order.createdAt,
                },
                {
                  id: otherId,
                  school: "Practice School",
                  classLabel: "LKG + LKG",
                  state: "IN_REVIEW",
                  createdAt: order.createdAt,
                },
              ],
            },
      );
    if (path === "guest/orders/" + otherId)
      return ok({
        ...order,
        id: otherId,
        state: "IN_REVIEW",
        childGroups: [order.childGroups[0], order.childGroups[0]],
      });
    if (path === "guest/orders/" + id) return ok(order);
    if (path === "guest/updates") return ok({ items: [] });
    if (path === "guest/orders/" + id + "/quotes") {
      const { recipeId, exclude, siblings } = req.postDataJSON();
      const childGroups = [{ recipeId, exclude }, ...siblings].map((input) => {
        const set = lists.find((x) => x.recipeId === input.recipeId);
        const items = set.items.filter((x) => !input.exclude.includes(x.skuId));
        return {
          ...set,
          ...input,
          items,
          omittedItems: set.items.filter((x) =>
            input.exclude.includes(x.skuId),
          ),
          totalPaise: items.reduce((n, x) => n + x.pricePaise * x.quantity, 0),
        };
      });
      order = {
        ...order,
        ...childGroups[0],
        childGroups,
        quoteId,
        version: 2,
        items: childGroups.flatMap((x) => x.items),
        totalPaise: childGroups.reduce((n, x) => n + x.totalPaise, 0),
      };
      return ok(order);
    }
    if (path === "guest/orders/" + id + "/submit") {
      order = { ...order, state: "SUBMITTED", version: 3 };
      return ok(order);
    }
    return route.fulfill({ status: 404, json: mockApiReply(route, { code: "NOT_FOUND" }) });
  });
  await page.goto("http://127.0.0.1:4102");
  const shop = page.url();
  await page.goto(new URL("/collection?event=A", shop).href);
  const grade = page.getByRole("combobox", { name: "Class", exact: true });
  const include = button("Include this set and choose another child");
  await grade.selectOption("LKG");
  await include.click();
  await page.getByText("Choose set for child 2").waitFor();
  await grade.selectOption("5");
  await button("Add Geometry notebook").click();
  await include.click();
  await page.getByText("Choose set for child 3").waitFor();
  await grade.selectOption("8");
  await button("Review quote").click();
  const consent = button("Accept this quote and submit");
  await consent.waitFor();
  assert.deepEqual(
    writes[1].body,
    {
      recipeId: "SET-LKG",
      exclude: ["EXTRA-0"],
      siblings: [
        { recipeId: "SET-5", exclude: [] },
        { recipeId: "SET-8", exclude: ["EXTRA-2"] },
      ],
    },
    "Child numbers must follow the order the family chose",
  );
  async function checkGroups() {
    for (const [n, row] of lists.entries()) {
      const heading = page.getByRole("heading", {
        name: new RegExp("Child " + (n + 1) + " · " + row.classLabel),
      });
      await heading.waitFor();
      const section = page.locator("section").filter({ has: heading }).last();
      const actual = await section.innerText();
      assert.ok(actual.includes(row.items[0].title));
      assert.ok(
        actual.includes(
          ["Subtotal ₹110.00", "Subtotal ₹250.00", "Subtotal ₹310.00"][n],
        ),
      );
      if (n === 1) assert.doesNotMatch(actual, /Removed/);
      else assert.ok(actual.includes("Removed · " + row.items[1].title));
      assert.doesNotMatch(actual, /EXTRA-/);
    }
    await page.getByText("₹670.00", { exact: true }).first().waitFor();
  }
  await checkGroups();
  await consent.click();
  await page.getByText("SUBMITTED", { exact: true }).waitFor();
  await page
    .getByRole("button", { name: "Order 1 · " + id.slice(-8), exact: true })
    .waitFor({ timeout: 6000 });
  await page.goto(shop);
  await checkGroups();
  assert.equal(await button("Edit booklist").count(), 0);
  await button("Switch or add order").click();
  const rows = page.locator(".familyRow");
  await rows
    .getByText("Practice School · Class LKG + 5 + 8", { exact: true })
    .waitFor();
  const locale = page.getByLabel("Language / भाषा / ভাষা").first();
  await locale.selectOption("bn");
  await page.getByText("উপমোট ₹250.00", { exact: true }).waitFor();
  await rows
    .getByText("Practice School · শ্রেণি LKG + LKG", { exact: true })
    .waitFor();
  await rows.getByText("যাচাই চলছে", { exact: true }).waitFor();
  assert.ok((await rows.first().innerText()).includes(id.slice(-8)));
  await locale.selectOption("hi");
  await page.getByText("उप-योग ₹310.00", { exact: true }).waitFor();
  await rows
    .getByText("Practice School · कक्षा LKG + 5 + 8", { exact: true })
    .waitFor();
  await rows.getByText("जाँच जारी है", { exact: true }).waitFor();
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  const choose = page.getByRole("button", {
    name: "ऑर्डर खोलें " + otherId.slice(-8),
    exact: true,
  });
  await choose.focus();
  await page.keyboard.press("Enter");
  await page.getByText(otherId, { exact: true }).waitFor();
  await page.getByText("जाँच जारी है", { exact: true }).waitFor();
  assert.equal(
    await page.evaluate(() => sessionStorage.getItem("nbbh:order")),
    otherId,
  );
  assert.deepEqual(
    writes.map((x) => x.path),
    [
      "guest/orders",
      "guest/orders/" + id + "/quotes",
      "guest/orders/" + id + "/submit",
    ],
  );
  assert.deepEqual(writes[2].body, { quoteId });
  assert.deepEqual(errors, []);
  console.log(
    "PASS children retain their class, order, missing titles and exact subtotals from selection to quote to reopened shop",
  );
} finally {
  await browser.close();
}
