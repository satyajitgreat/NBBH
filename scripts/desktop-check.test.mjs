import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import pg from "pg";

for (const mode of ["persistent", "disposable", "worker failure", "native"]) {
  test("Desktop smoke check with " + mode, async (t) => {
    const original = process.env;
    process.env = {
      ...original,
      APP_ENV: "local",
      COMPOSE_LOCAL: mode === "native" ? "no" : "yes",
      NBBH_DRILL: mode === "disposable" ? "disposable" : "",
      DATABASE_URL: "postgresql://postgres/nbbh_local",
    };
    const read = fs.readFileSync;
    t.after(() => {
      process.env = original;
      t.mock.restoreAll();
      syncBuiltinESMExports();
    });
    t.mock.method(fs, "readFileSync", (file, ...args) =>
      file === ".local/local/users.json"
        ? JSON.stringify({ cashier: "fixture", buyer: "fixture" })
        : read(file, ...args),
    );
    syncBuiltinESMExports();
    let pending = 0, polls = 0, closed = 0, logouts = 0, role;
    t.mock.method(globalThis, "fetch", async (url, opts) => {
      const path = new URL(url).pathname;
      if (path === "/") return new Response("__NEXT_DATA__");
      if (path.endsWith("/events")) return Response.json({ items: [] });
      if (path.endsWith("/sessions")) {
        role = JSON.parse(opts.body).userId;
        return Response.json({ token: "fixture" });
      }
      if (path.endsWith("/me")) return Response.json({ role: "CASHIER" });
      if (path.endsWith("/logout")) {
        pending++;
        logouts++;
        return Response.json({ signedOut: true });
      }
      if (path.endsWith("/desk") && role === "buyer")
        return Response.json({ location: "warehouse", cartons: [], bins: [] });
      return new Response(null, { status: 403 });
    });
    t.mock.method(pg.Client.prototype, "connect", async () => {});
    t.mock.method(pg.Client.prototype, "query", async (sql) => {
      assert.match(sql, /^select 1 from outbox where done is null limit 1$/);
      assert.equal(logouts, mode === "disposable" ? 2 : 1);
      polls++;
      if (mode === "worker failure") throw Error("fixture query failure");
      const rowCount = Number(pending > 0);
      pending = 0;
      return { rowCount };
    });
    t.mock.method(pg.Client.prototype, "end", async () => { closed++; });
    const check = import("./desktop-check.mjs?mode=" + encodeURIComponent(mode));
    if (mode === "worker failure")
      await assert.rejects(check, /fixture query failure/);
    else await check;
    assert.equal(polls, mode === "native" ? 0 : mode === "worker failure" ? 1 : 2);
    assert.equal(closed, mode === "native" ? 0 : 1);
  });
}
