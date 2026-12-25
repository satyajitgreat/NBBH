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
try {
  const p = await sign("admin");
  await click(p, "Restock");
  await p.getByText("Estimate pupil demand").click();
  await p.getByLabel("Previous pupils").fill("100");
  await p.getByLabel("Retention %").fill("90");
  await p.getByLabel("New pupils").fill("11");
  const shares = p.getByLabel("Group percentages");
  await shares.fill("50,49");
  await click(p, "Calculate forecast");
  await p.getByText(/adding to 100/).waitFor();
  await shares.fill("50,50");
  await click(p, "Calculate forecast");
  await p.getByText("101 pupils expected").waitFor();
  await p.getByText("Group 1 · 51 pupils").waitFor();
  await p.getByText("Group 2 · 50 pupils").waitFor();
  console.log("PASS browser pupil forecast, invalid mix and rounding");
  const row = p
    .locator("div.box.stack")
    .filter({ has: p.getByText("BK10", { exact: true }) })
    .last();
  await click(row, "View supply plan");
  await row.getByLabel("Free stock target").fill("23");
  await row.getByLabel("Purchase pack size").fill("6");
  await row.getByLabel("Planning reason").fill("Term opening forecast");
  await click(row, "Save draft settings");
  await row.getByText(/BK10 · shop · plan 2/).waitFor();
  await row.getByText("Recent changes and draft revisions").click();
  await row.getByText(/Term opening forecast/).waitFor();
  console.log("PASS browser restock target and planning history");
} finally {
  await browser.close();
}
