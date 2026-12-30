import assert from "node:assert/strict";
import { copper, tableLinks } from "../packages/contracts/studySources.ts";
import {
  outageMessage,
  stillUnavailable,
} from "../packages/contracts/studyRecovery.ts";
import { recordedClassroom } from "../packages/ui/recordedRecovery.ts";

export async function testRecoveryTour(browser, origin) {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  const endpoint = origin + "/api/teacher-recovery";
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    const start = await page.request.get(endpoint);
    assert.equal(start.status(), 200);
    assert.match(start.headers()["cache-control"], /no-store/);
    assert.deepEqual(Object.keys(await start.json()).sort(), [
      "cooldown",
      "enabled",
      "test",
    ]);
    const post = (data, from = origin) =>
      page.request.post(endpoint, { headers: { origin: from }, data });
    assert.equal((await post({}, "https://example.org")).status(), 403);
    assert.equal((await post({ question: "private" })).status(), 400);
    assert.equal((await post([])).status(), 400);
    assert.equal(
      (await page.request.get(endpoint + "?question=x")).status(),
      400,
    );
    assert.equal((await page.request.put(endpoint)).status(), 405);
    await page
      .context()
      .addCookies([{ name: "family-test", value: "unrelated", url: origin }]);
    const calls = [];
    let failed = false;
    await page.route(endpoint, async (route) => {
      const request = route.request();
      const run = request.method() === "POST";
      calls.push({
        method: request.method(),
        body: request.postData(),
        cookie: await request.headerValue("cookie"),
      });
      const test = structuredClone(recordedClassroom);
      if (failed) {
        test.retry = {
          lookup: test.outage,
          symbol: false,
          number: false,
          followUpMs: null,
          complete: true,
        };
      } else if (run) {
        test.retry = null;
        test.complete = false;
      }
      await route.fulfill({ json: { enabled: true, test, cooldown: 0 } });
    });
    await page.goto(origin + "/teacher?lang=en");
    await page.getByRole("link", { name: "Recovery demo" }).click();
    await page.waitForURL(origin + "/teacher/recovery?lang=en");
    await page.waitForLoadState("networkidle");
    const tour = page.getByRole("region", { name: "Recovery walkthrough" });
    const click = (name) => tour.getByRole("button", { name }).click();
    const answer = (i) => tour.getByText(copper[i].answer, { exact: true });
    const fit = async () =>
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
    await tour.getByText("Recorded example").waitFor();
    assert.equal(
      await tour.getByRole("group", { name: "Saved recovery runs" }).count(),
      0,
    );
    await fit();
    assert.equal(await tour.getByText("Simulated · 503").count(), 5);
    await click("Play replay");
    await click("Pause replay");
    await click(/Next/);
    await tour.getByText(outageMessage.hi).waitFor();
    assert.equal(await tour.getByRole("link").count(), 0);
    assert.equal(await answer(0).count(), 0);
    await click(/Automatic retry/);
    await tour.getByText("6.576 s").waitFor();
    await click(/Verified answer/);
    await answer(0).waitFor();
    assert.equal(await answer(1).count(), 0);
    assert.equal(
      await tour.getByRole("link").getAttribute("href"),
      tableLinks.CIAAW,
    );
    await click(/Follow-up/);
    await answer(1).waitFor();
    await tour.getByText("0 new requests").waitFor();
    await fit();
    await click(/Back/);
    assert.equal(await answer(1).count(), 0);
    assert.deepEqual(calls, []);
    await click("Run live demo");
    await tour.getByText(outageMessage.hi).waitFor();
    await answer(0).waitFor();
    await answer(1).waitFor();
    await click("Replay this run");
    await click(/Automatic retry/);
    await tour.getByText("6.5 s").waitFor();
    await click(/Follow-up/);
    await answer(1).waitFor();
    assert.deepEqual(calls, [
      { method: "POST", body: "{}", cookie: null },
      { method: "GET", body: null, cookie: null },
    ]);
    failed = true;
    await click("Run live demo");
    await tour.getByText(stillUnavailable.en).waitFor();
    assert.equal(await answer(0).count(), 0);
    assert.equal(await answer(1).count(), 0);
    assert.equal(await tour.getByRole("link").count(), 0);
    assert.equal(
      await tour.getByRole("button", { name: "Replay this run" }).count(),
      0,
    );
    await page.getByRole("link", { name: "हिन्दी" }).click();
    const hindi = page.getByRole("region", { name: "स्रोत जाँच का अभ्यास" });
    await hindi.getByRole("button", { name: /अगला सवाल/ }).click();
    await hindi.getByText(copper[1].answer).waitFor();
    await fit();
    assert.equal(calls.length, 3);
    assert.deepEqual(errors, []);
    console.log(
      "PASS five-stage recovery replay, live progress, failed recheck, privacy and Hindi on mobile",
    );
  } finally {
    await page.close();
  }
}
