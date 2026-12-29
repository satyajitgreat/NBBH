import assert from "node:assert/strict";
import { copper } from "../packages/contracts/studySources.ts";
import {
  outageMessage,
  recheckDelayMs,
  stillUnavailable,
} from "../packages/contracts/studyRecovery.ts";

// Use the real family page with a deterministic local teacher response. The
// server, source selection and cache are exercised separately in study-sources.
export async function testStudyRecovery(browser, origin) {
  const page = await browser.newPage({ viewport: { width: 360, height: 820 } });
  const calls = [],
    errors = [];
  const offline = { source: "unconfirmed", retry: true };
  const verified = (index) => ({
    source: "live",
    about: index ? "atomic number of copper" : "chemical symbol of copper",
    lesson: { explanation: copper[index].answer },
    citation: {
      alternate: true,
      url: "https://ciaaw.org/atomic-weights.htm",
      title: "CIAAW",
      retrievedAt: new Date().toISOString(),
    },
  });
  const replies = [offline, verified(0), offline, verified(1)];
  const field = page.getByRole("textbox");
  const card = page.getByRole("article");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const wait = (text) => page.getByText(text, { exact: true }).waitFor();
  const send = async (text) => {
    await field.fill(text);
    await field.press("Enter");
  };
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(origin + "/api/teacher", async (route) => {
    const request = route.request();
    calls.push(request.postDataJSON());
    await route.fulfill({ json: replies.shift() ?? offline });
  });
  try {
    await page.goto(origin + "/teacher?class=8&lang=hi", {
      waitUntil: "networkidle",
      timeout: 90000,
    });
    await button("पूछो").waitFor();
    await page.clock.install();
    const advance = () => page.clock.fastForward(recheckDelayMs + 500);
    for (const [i, item] of copper.entries()) {
      await send(item.question);
      await wait(outageMessage.hi);
      assert.equal(await field.inputValue(), item.question);
      assert.equal(calls.length, 2 * i + 1);
      if (!i) assert.equal(await card.count(), 0);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
      await advance();
      await card.getByText(item.answer, { exact: true }).waitFor();
      await wait("दोबारा जाँच करने पर जवाब की पुष्टि हो गई।");
      assert.equal(calls.length, 2 * i + 2);
      assert.deepEqual(calls.at(-1), calls.at(-2));
      assert.equal(calls.at(-1).previous, i ? verified(0).about : undefined);
      assert.equal(
        await card.getByRole("link").getAttribute("href"),
        verified(0).citation.url,
      );
    }
    await button("नया सवाल").click();
    await page.getByLabel(/Language/).selectOption("en");
    const question = "What is the chemical symbol for copper?";
    await send(question);
    await wait(outageMessage.en);
    await advance();
    await wait(stillUnavailable.en);
    assert.equal(await field.inputValue(), question);
    assert.equal(await card.count(), 0);
    await advance();
    assert.equal(calls.length, 6);
    for (const action of ["cancel", "edit", "reset", "mode"]) {
      await send(question);
      await wait(outageMessage.en);
      const count = calls.length;
      if (action === "cancel") await button("Stop recheck").click();
      if (action === "edit") await field.fill("A new draft");
      if (action === "reset") await button("New question").click();
      if (action === "mode") await button("Hint first").click();
      await advance();
      assert.equal(await button("Stop recheck").count(), 0);
      assert.equal(
        await field.inputValue(),
        action === "reset" ? "" : action === "edit" ? "A new draft" : question,
      );
      assert.equal(calls.length, count);
    }
    assert.deepEqual(errors, []);
    console.log(
      "PASS automatic recovery, Hindi follow-up context, bounded outage and cancellation",
    );
  } finally {
    await page.close();
  }
}
