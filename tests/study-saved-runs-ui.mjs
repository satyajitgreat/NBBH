import assert from "node:assert/strict";
import { copper, tableLinks } from "../packages/contracts/studySources.ts";
import { outageMessage } from "../packages/contracts/studyRecovery.ts";

function trackLookups(target) {
  const requests = [];
  const record = (request) => {
    const url = new URL(request.url());
    if (
      url.pathname.endsWith("/study-sources/check") ||
      url.pathname.startsWith("/api/teacher") ||
      Object.values(tableLinks).some(
        (link) => new URL(link).hostname === url.hostname,
      )
    ) {
      requests.push(url.pathname);
    }
  };
  target.on("request", record);
  return { requests, stop: () => target.off("request", record) };
}

export async function testGuidedReplay(page) {
  const link = page.getByRole("link", { name: /Open guided replay/ });
  assert.equal(await link.getAttribute("href"), "/#recovery-replays");
  const context = page.context();
  const lookups = trackLookups(context);
  let guided;
  try {
    const opened = context.waitForEvent("page");
    await link.click();
    guided = await opened;
    await guided.bringToFront();
    const tour = guided.getByRole("region", { name: "Recovery walkthrough" });
    const see = (value) => tour.getByText(value, { exact: true }).waitFor();
    for (const [source, origin] of [
      ["CIAAW", "Study Room"],
      ["PubChem", "Staff portal"],
    ]) {
      await see("Replay · " + source + " · " + origin);
      await see("Source dashboard · 1/5");
      await see(copper[0].question);
      await see(outageMessage.hi);
      await see("Study Room · 3/5");
      await see("Study Room · 4/5");
      await see(copper[0].answer);
      assert.equal(
        await tour.getByRole("link").getAttribute("href"),
        tableLinks[source],
      );
      await see("Study Room · 5/5");
      await see(copper[1].question);
      await see(copper[1].answer);
      await see("0 new requests");
    }
    await tour
      .getByRole("button", { name: "Play again", exact: true })
      .waitFor();
    assert.deepEqual(lookups.requests, []);
    console.log(
      "PASS guided replay link, automatic CIAAW to PubChem handoff, ten stages and final stop without live lookups",
    );
  } finally {
    lookups.stop();
    await guided?.close();
    await page.bringToFront();
  }
}

export async function testSavedRuns(page, tour) {
  const group = tour.getByRole("group", { name: "Saved recovery runs" });
  const button = (name) => tour.getByRole("button", { name });
  const pick = (name) => group.getByRole("button", { name });
  const text = (value) => tour.getByText(value, { exact: true });
  const lookups = trackLookups(page);
  try {
    await group.waitFor();
    assert.equal(await group.getByRole("button").count(), 2);
    await button("Play both runs").click();
    await text("Replay · CIAAW · Study Room").waitFor();
    await button("Pause replay").click();
    await button("Play replay").click();
    await button("Restart both runs").click();
    await text("1059 ms").waitFor();
    // Changing recordings must cancel the old timer and reset the stage.
    await pick(/PubChem direct/).click();
    await button(/Verified answer/).click();
    await button("Play replay").click();
    for (const [name, source, origin, outage, gap, total, misses] of [
      [/CIAAW fallback/, "CIAAW", "Study Room", 1059, "6.618 s", 4316, 3],
      [/PubChem direct/, "PubChem", "Staff portal", 839, "6.504 s", 1397, 0],
    ]) {
      await pick(name).click();
      await text("Replay · " + source + " · " + origin).waitFor();
      assert.equal(await pick(name).getAttribute("aria-pressed"), "true");
      assert.equal(await button("Play replay").isVisible(), true);
      assert.equal(await button(/Back/).isEnabled(), false);
      await text(outage + " ms").waitFor();
      assert.equal(await text("Simulated · 503").count(), 5);
      await button(/Next/).click();
      await text(outageMessage.hi).waitFor();
      assert.equal(await tour.getByRole("link").count(), 0);
      assert.equal(await text(copper[0].answer).count(), 0);
      await button(/Automatic retry/).click();
      await text(gap).waitFor();
      assert.equal(await text("Recorded · unavailable").count(), misses);
      assert.equal(await text("Recorded · 200").count(), 1);
      assert.equal(await text(total + " ms").count(), 2);
      assert.equal(await text(copper[0].answer).count(), 0);
      await button(/Verified answer/).click();
      await text(copper[0].answer).waitFor();
      assert.equal(await text(copper[1].answer).count(), 0);
      assert.equal(
        await tour.getByRole("link").getAttribute("href"),
        tableLinks[source],
      );
      await button(/Follow-up/).click();
      await text(copper[1].answer).waitFor();
      await text("1 cache hit").waitFor();
      await text("0 new requests").waitFor();
      await tour.getByText(/Follow-up time was 1 ms/).waitFor();
      await button("Play again").click();
      await button("Pause replay").click();
      await text(outage + " ms").waitFor();
    }
    await button("Recorded example").click();
    assert.deepEqual(lookups.requests, []);
    console.log(
      "PASS isolated CIAAW and PubChem five-stage staff replays, verified links, timing, switch and cache",
    );
  } finally {
    lookups.stop();
  }
}
