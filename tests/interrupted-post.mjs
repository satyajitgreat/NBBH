import assert from "node:assert/strict";

// Commit the real command, lose its first response and check the retry identity.
export async function interrupt(page, path, trigger, retryLabel) {
  const pattern = "**/api/v1/" + path;
  const attempts = [];
  await page.route(pattern, async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.continue();
    const response = await route.fetch();
    const reply = await response.json();
    attempts.push({
      status: response.status(),
      key: request.headers()["idempotency-key"],
      body: request.postDataJSON(),
      version: request.headers()["if-match"],
      id: reply.id ?? reply.items?.[0]?.id,
      empty: reply.items?.length === 0,
      labels: reply.items?.map((row) => row.id),
    });
    if (attempts.length === 1) return route.abort();
    await route.fulfill({ response });
  });
  await Promise.all([
    page.waitForEvent("requestfailed", {
      predicate: (r) => r.method() === "POST",
    }),
    trigger.click(),
  ]);
  assert.equal(attempts[0].status, 200);
  assert.ok(attempts[0].key);
  if (path.endsWith("/open")) assert.equal(attempts[0].empty, true);
  else assert.ok(attempts[0].id);
  assert.equal(
    await page
      .locator("form[data-intent],form[data-command],form[data-key]")
      .count(),
    0,
    "Keep staff evidence and command keys off the form",
  );
  const retry = page.getByRole("button", { name: retryLabel, exact: true });
  await retry.waitFor();
  assert.ok(await trigger.isDisabled());
  await Promise.all([page.waitForResponse(pattern), retry.click()]);
  assert.deepEqual(attempts, [attempts[0], attempts[0]]);
  await page.unroute(pattern);
  return attempts[0].id;
}
