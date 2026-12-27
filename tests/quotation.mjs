import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { call } from "../packages/api-client/index.ts";
import { quotationInput } from "../packages/contracts/quotation.ts";
import { estimate, simulateQuotation } from "../apps/api/quotation.ts";

const quote = quotationInput.parse({
  source: {
    kind: "manual",
    sets: 100,
    pricePaise: 120000,
    costPaise: 89000,
    booksPaise: 80000,
  },
  basis: "books",
  commissionBps: 1000,
  compareBps: 1500,
  targetBps: 1000,
  perSetPaise: 2000,
  fixedPaise: 200000,
  capPaise: null,
  discountBps: 0,
});
const run = (changes = {}) => estimate({ ...quote, ...changes }, []);
test("books only, operating expenses, price discount and alternative offer", () => {
  const x = run();
  assert.equal(x.salesPaise, 12000000);
  assert.equal(x.grossPaise, 3100000);
  assert.equal(x.proposed.commissionPaise, 800000);
  assert.equal(x.proposed.netPaise, 1900000);
  assert.equal(x.comparison.netPaise, 1500000);
  assert.equal(x.proposed.marginBps, 1583);
  assert.equal(x.breakEvenBps, 3375);
  assert.equal(x.targetLimitBps, 1875);
  const y = run({ discountBps: 1000, basis: "all" });
  assert.equal(y.proposed.commissionPaise, 1080000);
  assert.equal(y.proposed.netPaise, 420000);
  assert.equal(y.targetLimitBps, 388);
  assert.equal(run({ discountBps: 1000 }).eligiblePaise, 7200000);
});
test("cap, zero eligibility, unrecoverable costs and last affordable rate", () => {
  assert.equal(run({ capPaise: 100 }).breakEvenBps, 10000);
  assert.equal(
    run({ source: { ...quote.source, booksPaise: 0 } }).proposed
      .commissionPaise,
    0,
  );
  assert.equal(run({ fixedPaise: 5000000 }).breakEvenBps, null);
  assert.equal(run({ commissionBps: 3376 }).proposed.netPaise, -800);
  for (const targetBps of [0, 1, 999, 1000, 1500, 2500, 10000]) {
    const q = {
      targetBps,
      source: {
        ...quote.source,
        sets: 119,
        pricePaise: 131177,
        booksPaise: 68453,
      },
    };
    const ceiling = run(q).targetLimitBps;
    if (ceiling === null)
      assert(!run({ ...q, commissionBps: 0 }).proposed.meetsTarget);
    else {
      assert(run({ ...q, commissionBps: ceiling }).proposed.meetsTarget);
      if (ceiling < 10000)
        assert(!run({ ...q, commissionBps: ceiling + 1 }).proposed.meetsTarget);
    }
  }
});
test("rounds once on the aggregate, rejects malformed and unsafe projections", () => {
  const source = { ...quote.source, sets: 2, booksPaise: 5 };
  assert.equal(run({ source }).proposed.commissionPaise, 1);
  assert.equal(
    run({ source: { ...source, sets: 1 } }).proposed.commissionPaise,
    1,
  );
  for (const invalid of [
    { commissionBps: 10001 },
    { perSetPaise: -1 },
    { discountBps: 10000 },
    { targetBps: 2.1 },
    { source: { ...source, sets: 0 } },
    { source: { ...source, role: "ADMIN" } },
  ]) {
    assert(!quotationInput.safeParse({ ...quote, ...invalid }).success);
  }
  assert.throws(() => run({ source: { ...source, booksPaise: 200000 } }), {
    code: "QUOTE_BOOKS_EXCEED_PRICE",
  });
  assert.throws(
    () => run({ source: { ...source, pricePaise: 1e12, sets: 100000 } }),
    { code: "QUOTE_TOO_LARGE" },
  );
});
const lists = {
  kind: "lists",
  school: "A",
  lines: [{ recipeId: "A-5-Hindi", sets: 100, includeOptional: true }],
};
test("optional items and missing product costs are explicit", async () => {
  const db = {
    all: async () => [
      {
        id: "A-5-Hindi",
        category: "books",
        price: 50000,
        units: 1,
        cost: 35000,
      },
      {
        id: "A-5-Hindi",
        category: "notebooks",
        price: 20000,
        units: 2,
        cost: null,
        optional: true,
      },
    ],
  };
  await assert.rejects(simulateQuotation(db, { ...quote, source: lists }), {
    code: "QUOTE_COST_MISSING",
  });
  const x = await simulateQuotation(db, {
    ...quote,
    source: {
      ...lists,
      lines: [{ ...lists.lines[0], includeOptional: false }],
    },
  });
  assert.equal(x.salesPaise, 5000000);
  assert.equal(x.costPaise, 3500000);
});

if (process.env.APP_ENV === "test" && process.env.NBBH_DRILL === "disposable") {
  const base = "http://127.0.0.1:" + (process.env.PORT || 4100);
  const users = JSON.parse(readFileSync(".local/test/users.json"));
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  after(() => db.end());
  const tokens = [];
  async function login(userId) {
    const { token } = await call("login", {
      base,
      body: { userId, password: users[userId] },
    });
    tokens.push(token);
    return token;
  }
  after(async () => {
    for (const token of tokens) await call("logout", { base, token, body: {} });
  });
  test("permission and execution both deny non-admin accounts", async () => {
    const simulate = (token) =>
      call("simulateQuotation", { base, body: quote, token });
    await assert.rejects(simulate(undefined), { status: 401 });
    const guest = await call("guestSession", { base, body: {} });
    try {
      await assert.rejects(simulate(guest.token), { status: 403 });
    } finally {
      await call("guestLogout", { base, token: guest.token, body: {} });
    }
    for (const name of [
      "cashier",
      "reviewer",
      "packer",
      "buyer",
      "manager",
      "warehouse",
    ]) {
      const token = await login(name);
      assert(
        !(await call("me", { base, token })).permissions.includes(
          "simulateQuotation",
        ),
      );
      await assert.rejects(simulate(token), { status: 403 });
    }
  });
  test("admin quotation uses actual lists and posts no business data", async () => {
    const token = await login("admin");
    assert(
      (await call("me", { base, token })).permissions.includes(
        "simulateQuotation",
      ),
    );
    const balances = async () =>
      (
        await db.query(`select (select count(*) from journal) journal,
       (select count(*) from moves) moves,(select count(*) from accounting_requests) agreements,
       (select count(*) from commission_activity) fees,(select count(*) from commands) commands,
       (select count(*) from outbox where op='simulateQuotation') queued`)
      ).rows[0];
    const before = await balances();
    const key = randomUUID();
    const api = (source, changes = {}) =>
      call("simulateQuotation", {
        base,
        token,
        key,
        body: { ...quote, source, ...changes },
      });
    assert.equal((await api(quote.source)).proposed.netPaise, 1900000);
    const x = await api({
      ...lists,
      lines: [
        ...lists.lines,
        { recipeId: "A-6-Hindi-French", sets: 15, includeOptional: true },
      ],
    });
    assert.equal(x.sets, 115);
    assert.equal(x.salesPaise, 11800000);
    assert.equal(x.costPaise, 74000 * 100 + 88000 * 15);
    assert.equal(x.eligiblePaise, 9500000);
    assert.equal(x.proposed.commissionPaise, 950000);
    assert.equal(x.lines.length, 2);
    await assert.rejects(api({ ...lists, school: "B" }), {
      status: 422,
      code: "QUOTE_LIST_UNAVAILABLE",
    });
    await assert.rejects(
      api({ ...lists, lines: [...lists.lines, ...lists.lines] }),
      { status: 422 },
    );
    await assert.rejects(api(quote.source, { commissionBps: -1 }), {
      status: 422,
    });
    assert.deepEqual(await balances(), before);
  });
}
