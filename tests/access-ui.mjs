import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
assert.equal(process.env.APP_ENV, "test");
const users = JSON.parse(readFileSync(".local/test/users.json"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
async function check(page, name) {
  const issues = await page.evaluate(() => {
    const problems = [];
    if (parseFloat(getComputedStyle(document.documentElement).fontSize) < 23.9)
      problems.push("font scaling inactive");
    if (document.documentElement.scrollWidth > innerWidth + 1)
      problems.push(
        "overflow " +
          document.documentElement.scrollWidth +
          "px " +
          Array.from(document.querySelectorAll("body *"))
            .filter(
              (n) =>
                n.getBoundingClientRect().right > innerWidth + 1 &&
                !n.closest(".scroll"),
            )
            .slice(0, 6)
            .map((n) => n.tagName + "." + n.className)
            .join(" "),
      );
    for (const n of document.querySelectorAll("button,input,select,textarea")) {
      if (
        !n.checkVisibility({ visibilityProperty: true }) ||
        n.closest("[hidden],details:not([open])")
      )
        continue;
      if (
        n.getAttribute("aria-label")?.trim() ||
        n
          .getAttribute("aria-labelledby")
          ?.split(" ")
          .some((id) => document.getElementById(id)?.textContent.trim())
      )
        continue;
      if (Array.from(n.labels ?? []).some(label => label.textContent.trim()) || (n.tagName === "BUTTON" && n.innerText.trim()))
        continue;
      problems.push(n.tagName + " " + (n.name || n.type) + " lacks a name");
    }
    return problems;
  });
  assert.deepEqual(issues, [], name + " " + issues.join(", "));
  assert.equal(await page.locator("main h1:visible").count(), 1);
}
async function open(port, path, title, ready) {
  const p = await browser.newPage({
    viewport: { width: 320, height: 740 },
    reducedMotion: "reduce",
  });
  p.setDefaultTimeout(12000);
  await p.goto("http://127.0.0.1:" + port + path);
  await p.getByLabel(ready).waitFor();
  assert.ok((await p.title()).startsWith(title));
  assert.equal(await p.locator("html").getAttribute("lang"), "en");
  await p.addStyleTag({ content: "html { font-size: 150% !important }" });
  await p.keyboard.press("Tab");
  assert.equal(await p.locator(":focus").getAttribute("href"), "#main");
  await p.keyboard.press("Enter");
  await p.locator("main:focus").waitFor();
  await check(p, title);
  return p;
}
try {
  const guest = await open(4102, "/collection?event=A", "School collection", "Class");
  await guest.getByLabel("Class").selectOption("5");
  await guest.getByLabel("Second language").selectOption("Hindi");
  await guest
    .getByRole("button", { name: "Review quote", exact: true })
    .press("Enter");
  await guest.getByText("Accept this quote and submit").waitFor();
  await check(guest, "Family estimate");
  console.log(
    "PASS browser narrow guest collection, keyboard skip and enlarged family quote",
  );
  const staff = await open(4101, "/", "Staff desk", "Staff ID");
  await staff.getByLabel("Staff ID").fill("admin");
  await staff.getByLabel("Password", { exact: true }).fill(users.admin);
  await staff.getByLabel("Password", { exact: true }).press("Enter");
  await staff.getByRole("navigation", { name: "Staff tools" }).waitFor();
  await staff
    .getByRole("link", { name: "Skip desk navigation" })
    .press("Enter");
  await staff.locator("#active-section:focus").waitFor();
  await check(staff, "Overview");
  console.log(
    "PASS browser narrow staff sign-in, keyboard navigation and enlarged overview",
  );
  await staff
    .getByRole("button", { name: "Administration", exact: true })
    .press("Enter");
  await staff
    .getByText("Digital payment exceptions", { exact: true })
    .press("Enter");
  // The parent administration fieldset is disabled during its initial fetch.
  // A keyboard press on a disabled button can be lost before focus moves.
  const refresh = staff
    .getByRole("button", { name: "Refresh payment evidence", exact: true })
    .and(staff.locator("button:enabled"));
  await refresh.waitFor();
  const [evidence] = await Promise.all([
    staff.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        new URL(response.url()).pathname === "/api/v1/admin/payment-cases",
    ),
    refresh.press("Enter"),
  ]);
  assert.equal(evidence.status(), 200);
  await staff.getByLabel("Payment work queue").waitFor();
  await check(staff, "Digital payment review");
  console.log("PASS browser enlarged payment queue and keyboard-only refresh");
} finally {
  await browser.close();
}
