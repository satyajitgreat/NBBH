import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { call } from "../packages/api-client/index.ts";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const users = JSON.parse(readFileSync(".local/test/users.json", "utf8"));
const base = "http://127.0.0.1:" + (process.env.PORT || 4100);
const tokens = [];
async function login(userId) {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  tokens.push(token);
  return (op, options = {}) => call(op, { base, token, ...options });
}
const header = "skuId,title,pricePaise,publisher";
const summary = (actor, after) =>
  actor("imports", {
    query: after ? { view: "summary", after } : { view: "summary" },
  });
const stage = (actor, csv) => actor("stage", { body: { csv } });

test("the batch selector pages through summaries without sending title rows or prices", async () => {
  const tag = randomUUID().slice(0, 8);
  try {
    const owner = await login("buyer"),
      admin = await login("admin"),
      other = await login("manager");
    const titles = Array.from({ length: 5000 }, (_, n) =>
      [tag + n, "Class reader " + n, 12345, "P1"].join(","),
    );
    const csv = [header, ...titles].join("\n");
    const big = await stage(owner, csv);
    const basic = await stage(
      owner,
      header + "\n" + tag + "R,Initial title,100,P1",
    );
    const revised = await owner("reviseImport", {
      id: basic.id,
      version: basic.version,
      body: {
        csv:
          header +
          "\n" +
          tag +
          "R,Corrected title,120,P1\n" +
          tag +
          "S,Second title,150,P1",
        reason: "Verify updated count",
      },
    });
    const ownIds = [big.id, basic.id];
    for (let n = 0; n < 24; n++)
      ownIds.push(
        (
          await stage(
            owner,
            header + "\n" + tag + "A" + n + ",Short batch " + n + ",500,P1",
          )
        ).id,
      );
    const privateBatch = await stage(
      admin,
      header +
        ",publisherName,category,costPaise,barcode\n" +
        tag +
        "P,Private cost title,12345," +
        tag +
        "P,Example Press,books,9345," +
        tag +
        "BAR",
    );
    const legacy = await owner("imports");
    assert.equal(legacy.items.find((x) => x.id === big.id).items.length, 5000);
    const first = await summary(owner);
    const bytes = (result) => Buffer.byteLength(JSON.stringify(result));
    console.log("Import list JSON bytes", {
      legacy: bytes(legacy),
      firstPage: bytes(first),
    });
    assert.equal(first.items.length, 25);
    assert.ok(bytes(first) < 5000);
    const collect = async (actor, page) => {
      const rows = [];
      for (let n = 0; ; n++) {
        assert.ok(n < 50, "summary pagination did not terminate");
        assert.ok(page.items.length <= 25);
        for (const item of page.items) {
          assert.deepEqual(Object.keys(item).sort(), [
            "id",
            "titleCount",
            "uid",
            "version",
          ]);
          rows.push(item);
        }
        if (page.nextCursor === null) break;
        assert.equal(page.nextCursor, page.items.at(-1).id);
        page = await summary(actor, page.nextCursor);
      }
      assert.equal(new Set(rows.map((x) => x.id)).size, rows.length);
      return rows;
    };
    const rows = await collect(owner, first);
    assert.ok(ownIds.every((id) => rows.some((x) => x.id === id)));
    assert.ok(rows.every((x) => x.uid === "buyer"));
    assert.equal(rows.find((x) => x.id === big.id).titleCount, 5000);
    assert.deepEqual(
      rows.find((x) => x.id === basic.id),
      { id: basic.id, uid: "buyer", version: revised.version, titleCount: 2 },
    );
    const adminRows = await collect(admin, await summary(admin));
    assert.ok(
      adminRows.some((x) => x.id === privateBatch.id) &&
        adminRows.some((x) => x.id === big.id),
    );
    const foreign = await collect(other, await summary(other));
    assert.ok(foreign.every((x) => x.uid === "manager"));
    await assert.rejects(other("importHistory", { id: big.id }), {
      status: 403,
    });
    for (const query of [
      { view: "full" },
      { view: "summary", after: "bad" },
      { after: big.id },
      { view: "summary", owner: "admin" },
    ]) {
      await assert.rejects(owner("imports", { query }), { status: 422 });
    }
    await assert.rejects(
      stage(owner, [header, ...titles.reverse()].join("\r\n")),
      { code: "DUPLICATE_IMPORT" },
    );
  } finally {
    for (const token of tokens) await call("logout", { base, token, body: {} });
  }
});
