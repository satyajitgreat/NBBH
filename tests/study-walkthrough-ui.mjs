import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { tableLinks } from "../packages/contracts/studySources.ts";

export const savedPath = "/api/v1/admin/study-sources/walkthrough";

export async function testWalkthrough(page) {
  const folder = await mkdtemp(join(tmpdir(), "nbbh-walkthrough-"));
  const button = (root, name) =>
    root.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog", { name: "Saved walkthrough" });
  const frame = dialog.frameLocator('iframe[title="Captured recovery stages"]');
  const requests = [];
  const watch = (request) => {
    const u = new URL(request.url());
    if (
      u.pathname === savedPath ||
      u.pathname.endsWith("/study-sources/check") ||
      u.pathname.startsWith("/api/teacher") ||
      Object.values(tableLinks).some(
        (link) => new URL(link).hostname === u.hostname,
      )
    )
      requests.push([request.method(), u.pathname]);
  };
  page.on("request", watch);
  let offline;
  try {
    // Even a well-formed response must not put a different run under a caption.
    await page.route(
      "**" + savedPath,
      async (route) => {
        const response = await route.fetch();
        const { screens } = await response.json();
        [screens[2], screens[7]] = [screens[7], screens[2]];
        await route.fulfill({ response, json: { screens } });
      },
      { times: 1 },
    );
    await button(page, "Saved walkthrough").click();
    await dialog.getByRole("alert").waitFor();
    assert.equal(await dialog.locator("iframe, a[download]").count(), 0);
    const loaded = page.waitForResponse(
      (r) => new URL(r.url()).pathname === savedPath,
    );
    await button(dialog, "Retry").click();
    const response = await loaded;
    assert.equal(response.status(), 200);
    assert.match(response.headers()["cache-control"], /no-store/);
    const { screens } = await response.json();
    assert.equal(screens.length, 12);
    assert.equal(new Set(screens).size, 12);
    await frame.getByText("1 / 12", { exact: true }).waitFor();
    assert.equal(await button(frame, "Back").isDisabled(), true);
    await button(frame, "Play both runs").click();
    await frame.getByText("2 / 12", { exact: true }).waitFor();
    await button(frame, "Next").click();
    await frame.getByText("3 / 12", { exact: true }).waitFor();
    await button(frame, "Play").click();
    await button(frame, "Pause").click();
    await button(frame, "PubChem direct").click();
    await frame.getByText("8 / 12", { exact: true }).waitFor();
    await button(frame, "Back").click();
    await frame.getByText(/CIAAW.*29/).waitFor();
    await button(frame, "Play").click();
    await frame.getByText("8 / 12", { exact: true }).waitFor();
    await button(frame, "Pause").click();
    const slider = frame.getByRole("slider");
    await slider.press("End");
    await frame.getByText(/PubChem.*29/).waitFor();
    assert.equal(await button(frame, "Next").isDisabled(), true);
    await button(frame, "Play again").click();
    await button(frame, "Pause").click();
    await frame.getByText("1 / 12", { exact: true }).waitFor();
    await button(frame, "CIAAW fallback").click();
    await frame.getByText(/CIAAW.*ताँबे/).waitFor();
    const download = page.waitForEvent("download");
    await dialog.getByRole("link", { name: "Download offline copy" }).click();
    const file = await download;
    assert.equal(file.suggestedFilename(), "NBBH-Study-Room-Replay.html");
    const path = join(folder, file.suggestedFilename());
    await file.saveAs(path);
    await button(dialog, "Close walkthrough").click();
    await dialog.waitFor({ state: "detached" });
    assert.deepEqual(requests, [["GET", savedPath], ["GET", savedPath]]);

    // A separate offline context has no ERP session and no access to the API.
    offline = await page
      .context()
      .browser()
      .newContext({ offline: true, viewport: { width: 360, height: 780 } });
    const copy = await offline.newPage();
    const external = [];
    copy.on("request", (r) => {
      if (/^https?:/.test(r.url())) external.push(r.url());
    });
    await copy.goto(pathToFileURL(path).href);
    for (let n = 1; n <= 12; n++) {
      await copy.getByText(n + " / 12", { exact: true }).waitFor();
      const size = await copy.getByRole("img").evaluate(async (image) => {
        await image.decode();
        return [image.naturalWidth, image.naturalHeight];
      });
      assert.deepEqual(size, [1366, 641]);
      if (n === 6 || n === 11) await copy.getByText(/ताँबे.*Cu/).waitFor();
      if (n === 7 || n === 12) await copy.getByText(/इसका.*29/).waitFor();
      if (n < 12) await button(copy, "Next").click();
    }
    await button(copy, "Zoom").click();
    assert.ok(
      await copy.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    assert.deepEqual(external, []);
    console.log(
      "PASS admin walkthrough, 12 captured screens, playback, navigation, Hindi follow-ups and standalone mobile download",
    );
  } finally {
    page.off("request", watch);
    await offline?.close();
    await rm(folder, { recursive: true, force: true });
  }
}
