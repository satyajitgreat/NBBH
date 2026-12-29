import { overlappingCommands } from "./overlap.mjs";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { target } from "../database/target.mjs";
import { call } from "../packages/api-client/index.ts";
import { offer as publicOffer } from "../packages/contracts/schoolCopy.ts";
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
test("school copies reconcile aggregate discounts, caps and fractional paise without exposing costs", () => {
  const copy = {
    school: "School",
    year: null,
    lines: [{ label: "Class 1", sets: 2, pricePaise: 3 }],
    sets: 2,
    listPaise: 6,
    discountPaise: 1,
    salesPaise: 5,
    eligiblePaise: 5,
    basis: "all",
    commissionBps: 1000,
    commissionPaise: 1,
    capPaise: null,
  };
  publicOffer.parse(copy);
  publicOffer.parse({ ...copy, capPaise: 0, commissionPaise: 0 });
  for (const change of [
    { sets: 1 },
    { listPaise: 7 },
    { discountPaise: 0 },
    { salesPaise: 6 },
    { eligiblePaise: 4 },
    { commissionPaise: 0 },
    { capPaise: 0 },
    { lines: [{ ...copy.lines[0], costPaise: 1 }] },
  ])
    assert.equal(publicOffer.safeParse({ ...copy, ...change }).success, false);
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
  const selected = {
    ...quote,
    source: {
      ...lists,
      lines: [{ ...lists.lines[0], includeOptional: false }],
    },
  };
  for (const change of [{ name: "New name" }, { publication: "New edition" }]) {
    const revised = await simulateQuotation(
      { all: async () => (await db.all()).map((r) => ({ ...r, ...change })) },
      selected,
    );
    assert.equal(revised.salesPaise, x.salesPaise);
    assert.notEqual(revised.previewDigest, x.previewDigest);
  }
});

if (process.env.APP_ENV === "test" && process.env.NBBH_DRILL === "disposable") {
  const port = process.env.PORT || "4100";
  assert.match(port, /^[1-9][0-9]{0,4}$/);
  assert.ok(Number(port) <= 65535);
  const base = "http://127.0.0.1:" + port;
  const users = JSON.parse(readFileSync(".local/test/users.json"));
  const db = new pg.Client(target().config);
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
  const terms = {
    ...quote,
    commissionBps: 1500,
    compareBps: 1000,
    source: {
      ...lists,
      lines: [
        ...lists.lines,
        { recipeId: "A-6-Hindi-French", sets: 15, includeOptional: true },
      ],
    },
  };
  const expected = {
    previewDigest: "0".repeat(64),
    salesPaise: 11800000,
    eligiblePaise: 9500000,
    commissionPaise: 1425000,
    netPaise: 1225000,
    grossPaise: 3080000,
    prices: [100000, 120000],
  };
  async function denyOffers(token, status) {
    for (const operation of [
      "saveSchoolQuotation",
      "schoolQuotations",
      "schoolQuotationPdf",
    ]) {
      await assert.rejects(
        call(operation, {
          base,
          token,
          id: randomUUID(),
          body: { terms, expected },
        }),
        { status },
      );
    }
  }
  test("permission and execution both deny non-admin accounts", async () => {
    const simulate = (token) =>
      call("simulateQuotation", { base, body: quote, token });
    await assert.rejects(simulate(undefined), { status: 401 });
    await denyOffers(undefined, 401);
    const guest = await call("guestSession", { base, body: {} });
    try {
      await assert.rejects(simulate(guest.token), { status: 403 });
      await denyOffers(guest.token, 403);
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
      await denyOffers(token, 403);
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
    assert.equal(x.schoolName, "School A");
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
  test("save once, retain only school terms and generate a confidential school PDF", async () => {
    const token = await login("admin");
    const key = randomUUID();
    const preview = await call("simulateQuotation", {
      base,
      token,
      body: terms,
    });
    assert.match(preview.previewDigest, /^[0-9a-f]{64}$/);
    const reviewed = { ...expected, previewDigest: preview.previewDigest };
    const save = (body, k = randomUUID()) =>
      call("saveSchoolQuotation", { base, token, key: k, body });
    const list = (query = {}) =>
      call("schoolQuotations", { base, token, query });
    const business = async () =>
      (
        await db.query(`select
      (select count(*) from journal) journal,(select count(*) from moves) moves,
      (select count(*) from accounting_requests) agreements,
      (select count(*) from commission_activity) fees`)
      ).rows[0];
    const count = async () =>
      Number(
        (await db.query("select count(*) from school_quotation_copies")).rows[0]
          .count,
      );
    const before = await business(),
      initial = await count();
    await assert.rejects(save({ terms: quote, expected }), { status: 422 });
    await assert.rejects(
      save({ terms, expected, offer: { costPaise: 8720000 } }),
      { status: 422 },
    );
    await assert.rejects(save({ terms, expected }), {
      status: 409,
      code: "QUOTE_CHANGED",
    });
    // The cap is higher than the proposed fee, so all monetary checks still match.
    await assert.rejects(
      save({ terms: { ...terms, capPaise: 2000000 }, expected: reviewed }),
      { status: 409, code: "QUOTE_CHANGED" },
    );
    await db.query("update events set name='Renamed School A' where id='A'");
    try {
      const renamed = await call("simulateQuotation", {
        base,
        token,
        body: terms,
      });
      assert.equal(renamed.schoolName, "Renamed School A");
      assert.equal(renamed.salesPaise, preview.salesPaise);
      assert.notEqual(renamed.previewDigest, preview.previewDigest);
      await assert.rejects(save({ terms, expected: reviewed }), {
        status: 409,
        code: "QUOTE_CHANGED",
      });
    } finally {
      await db.query("update events set name=$1 where id='A'", [
        preview.schoolName,
      ]);
    }
    for (const stale of [
      { netPaise: 0 },
      { prices: [99999, 120000] },
      { commissionPaise: 950000 },
    ]) {
      await assert.rejects(
        save({ terms, expected: { ...reviewed, ...stale } }),
        { status: 409, code: "QUOTE_CHANGED" },
      );
    }
    assert.equal(await count(), initial);
    const record = ({ requestId, serverTime, ...copy }) => copy;
    const saved = record(await save({ terms, expected: reviewed }, key));
    assert.deepEqual(
      record(await save({ terms, expected: reviewed }, key)),
      saved,
    );
    await assert.rejects(
      save({ terms: { ...terms, compareBps: 700 }, expected }, key),
      { status: 409, code: "KEY_REUSED" },
    );
    assert.equal(await count(), initial + 1);
    const { id, reference, offer } = saved;
    assert.match(reference, /^NBBH-Q-\d{4}-\d{4,}$/);
    assert.equal(offer.school, "School A");
    assert.equal(offer.sets, 115);
    assert.equal(offer.commissionBps, 1500);
    assert.equal(offer.commissionPaise, 1425000);
    assert.equal(offer.salesPaise, 11800000);
    assert.equal(offer.eligiblePaise, 9500000);
    assert.deepEqual(
      offer.lines.map((l) => [l.sets, l.pricePaise]),
      [
        [100, 100000],
        [15, 120000],
      ],
    );
    const stored = (
      await db.query("select offer from school_quotation_copies where id=$1", [
        id,
      ])
    ).rows[0].offer;
    assert.deepEqual(stored, offer);
    const command = (
      await db.query(
        "select to_jsonb(c) as record from commands c where key=$1",
        [key],
      )
    ).rows[0].record;
    assert.doesNotMatch(
      JSON.stringify(command),
      /costPaise|netPaise|grossPaise|marginBps|targetBps|compareBps|fixedPaise|breakEvenBps/i,
    );
    assert.doesNotMatch(
      JSON.stringify(saved),
      /cost|profit|margin|expense|gross|netPaise|target|fixed|compare|breakEven|recipeId|author|previewDigest/i,
    );
    assert.deepEqual((await list()).items[0], saved);
    assert(!(await list({ before: id })).items.some((i) => i.id === id));
    await assert.rejects(
      db.query("update school_quotation_copies set offer=offer where id=$1", [
        id,
      ]),
      { code: "P0001" },
    );
    await assert.rejects(
      db.query("delete from school_quotation_copies where id=$1", [id]),
      { code: "P0001" },
    );
    await assert.rejects(
      call("schoolQuotationPdf", { base, token, id: randomUUID() }),
      { status: 404 },
    );
    await assert.rejects(
      call("schoolQuotationPdf", {
        base,
        token,
        id,
        query: { includeCosts: "1" },
      }),
      { status: 422 },
    );
    const pdf = await call("schoolQuotationPdf", { base, token, id });
    const bytes = Buffer.from(await pdf.arrayBuffer());
    assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
    const path = base + "/api/v1/admin/school-quotations/" + id + "/school.pdf";
    for (const [suffix, mode] of [
      ["", "inline"],
      ["?download=1", "attachment"],
    ]) {
      const response = await fetch(path + suffix, {
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        headers: { Authorization: "Bearer " + token },
      });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("content-type"), "application/pdf");
      assert.equal(
        response.headers.get("content-disposition"),
        mode + '; filename="' + reference + '.pdf"',
      );
      assert.match(response.headers.get("cache-control"), /no-store/);
      assert.ok(
        Buffer.from(await response.arrayBuffer()).equals(bytes),
        "The saved document changed",
      );
    }
    assert.deepEqual(await business(), before);
  });
  test("concurrent quotation retries return one immutable record and one command", async () => {
    const token = await login("admin"),
      key = randomUUID();
    const { previewDigest } = await call("simulateQuotation", { base, token, body: terms });
    const req = () =>
      call("saveSchoolQuotation", {
        base,
        token,
        key,
        body: { terms, expected: { ...expected, previewDigest } },
        signal: AbortSignal.timeout(16000),
      });
    const rows = async () =>
      Number(
        (await db.query("select count(*) from school_quotation_copies")).rows[0]
          .count,
      );
    const before = await rows();
    const [first, second] = await overlappingCommands(db, key, req);
    assert.equal(first.id, second.id);
    assert.deepEqual(first.offer, second.offer);
    assert.equal(first.reference, second.reference);
    assert.equal(await rows(), before + 1);
    assert.equal(
      (await db.query("select count(*) from commands where key=$1", [key]))
        .rows[0].count,
      "1",
    );
    assert.equal(
      (
        await db.query(
          "select count(*) from outbox where resource=$1 and op='saveSchoolQuotation'",
          [first.id],
        )
      ).rows[0].count,
      "1",
    );
  });
}
