import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomInt } from "node:crypto";
import { pool, sql } from "../dist/apps/api/core.js";
import { sales } from "../dist/apps/api/sales.js";
import { responses } from "../dist/packages/contracts/responses.js";
import { aliasKey, validISBN } from "../dist/apps/api/catalogue.js";

assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
assert.equal(new URL(process.env.DATABASE_URL).pathname, "/nbbh_test");
test.after(() => pool.end());

async function catalogue(run) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const db = sql(client);
    const key = randomUUID().slice(0, 8);
    const loc = "CLASS-" + key,
      other = "ALT-" + key;
    const sku = (i) => "CAT-" + key + "-" + i;
    const title = "River Reader " + key;
    const isbnPrefix = "978" + String(randomInt(1e9)).padStart(9, "0");
    const isbn =
      isbnPrefix +
      ((10 -
        ([...isbnPrefix].reduce(
          (sum, d, i) => sum + Number(d) * (i % 2 ? 3 : 1),
          0,
        ) %
          10)) %
        10);
    assert.ok(validISBN(isbn));
    await db.all(
      `insert into products(sku,title,price,cost,barcode)
     select $1::text||i,$2,30000,17000,case when i=121 then $3::text when i>60 then $1::text||'B'||i end
     from generate_series(1,121) i`,
      sku(""),
      title,
      isbn,
    );
    await db.all(
      `insert into stock(loc,sku,units,held)
     select $1,$2::text||i,case when i<=60 then 20 else i-60 end,case when i<=60 then 20 else 0 end
     from generate_series(1,121) i`,
      loc,
      sku(""),
    );
    await db.all(
      "insert into stock(loc,sku,units,held) values($1,$2,99,0)",
      other,
      sku(1),
    );
    const search = async (q, cursor, school = loc) => {
      const data = await sales(db, "products", { loc: school }, {}, "", 1, "", {
        q,
        cursor,
      });
      for (const item of data.items)
        assert.deepEqual(
          Object.keys(item).filter(
            (x) =>
              ![
                "skuId",
                "title",
                "pricePaise",
                "available",
                "barcode",
                "suggestion",
              ].includes(x),
          ),
          [],
        );
      return responses.products.parse(data);
    };
    await run({ db, loc, other, title, sku, isbn, search, key });
  } finally {
    await client.query("rollback");
    client.release();
  }
}

test("The first title page shows school stock before barcode-free titles that are fully held", async () => {
  await catalogue(async ({ search, title, sku, other }) => {
    const one = await search(title);
    assert.equal(one.items[0].skuId, sku(121));
    assert.equal(one.items[0].available, 61);
    assert.equal(one.nextCursor, "50");
    const two = await search(title, one.nextCursor);
    assert.equal(two.nextCursor, "100");
    const three = await search(title, two.nextCursor);
    assert.equal(three.nextCursor, null);
    const all = [...one.items, ...two.items, ...three.items];
    assert.equal(all.length, 121);
    assert.equal(new Set(all.map((x) => x.skuId)).size, 121);
    assert.ok(all.every((x, i) => x.available === Math.max(61 - i, 0)));
    assert.deepEqual((await search(title, "50")).items, two.items);
    const otherPage = await search(title, undefined, other);
    assert.equal(otherPage.items[0].skuId, sku(1));
    assert.equal(otherPage.items[0].available, 99);
    assert.equal((await search(sku(1).toLowerCase())).items[0].available, 0);
  });
});
test("Formatted ISBN barcodes resolve exactly and do not override an explicit stock code", async () => {
  await catalogue(async ({ db, isbn, search, sku }) => {
    const printed =
      isbn.slice(0, 3) + "-" + isbn.slice(3, 6) + "-" + isbn.slice(6);
    for (const query of [
      isbn,
      printed,
      "  " + printed.replaceAll("-", " ") + "  ",
    ]) {
      const result = await search(query);
      assert.deepEqual(
        result.items.map((x) => x.skuId),
        [sku(121)],
      );
      assert.equal(result.items[0].suggestion, undefined);
      assert.equal(result.nextCursor, null);
      assert.deepEqual((await search(query, "50")).items, []);
    }
    await db.all(
      "insert into products(sku,title,price,cost) values($1,'Explicit identifier',10000,6000)",
      printed,
    );
    assert.deepEqual(
      (await search(printed)).items.map((x) => x.skuId),
      [printed],
    );
    const bad = printed.slice(0, -1) + ((Number(printed.at(-1)) + 1) % 10);
    assert.deepEqual((await search(bad)).items, []);
  });
});
test("Only scalar text and a bounded numeric cursor can reach the product query", async () => {
  await catalogue(async ({ search, title }) => {
    for (const input of [
      [title, ["50"]],
      [[title], "0"],
      [title, "1.5"],
      [title, "10000000"],
      ["L".repeat(200), undefined],
    ]) {
      await assert.rejects(search(...input), {
        status: 422,
        code: "INVALID_QUERY",
      });
    }
  });
});
test("A local name, its spelling suggestion and retirement stay scoped to the assigned school", async () => {
  await catalogue(async ({ db, loc, other, search, sku, key }) => {
    const name =
      "पुस्तक " +
      [...key]
        .map((c) => String.fromCharCode(97 + Number.parseInt(c, 16)))
        .join("");
    const miss = name.slice(0, -1) + "z";
    await db.all(
      "insert into catalogue_aliases(loc,sku,label,lookup,kind,author) values($1,$2,$3,$4,'NAME','fixture')",
      loc,
      sku(111),
      name,
      aliasKey(name),
    );
    assert.equal((await search(name)).items[0].skuId, sku(111));
    assert.ok(
      (await search(miss)).items.some(
        (x) => x.skuId === sku(111) && x.suggestion,
      ),
    );
    assert.ok(
      !(await search(miss, undefined, other)).items.some(
        (x) => x.skuId === sku(111),
      ),
    );
    await db.all(
      "update catalogue_aliases set retired_by='checker' where loc=$1",
      loc,
    );
    assert.ok(!(await search(miss)).items.some((x) => x.skuId === sku(111)));
  });
});
