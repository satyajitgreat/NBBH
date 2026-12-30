import { lostAccess, familyKey, basketKey, ref } from "../apps/customer/familySession.ts";
import * as requests from "../apps/customer/requests.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  familySelection,
  resolveList,
  currentQuote,
  stage,
  classChoices,
  removedTitles,
  selectionTotals,
  initialExclusions,
  readSelection,
  savedSelection,
} from "../apps/customer/selection.ts";
test("One to five sets keep selection order, including repeated classes with different exclusions", () => {
  const sets = ["A", "B", "A", "C", "A"].map((recipeId, i) => ({
    recipeId,
    exclude: ["omitted-" + i],
    label: "display only",
    pricePaise: 10,
  }));
  for (let n = 1; n <= sets.length; n++) {
    const body = familySelection(sets.slice(0, n - 1), sets[n - 1]);
    const { siblings, ...first } = body;
    if (n === 1) assert.ok(!("siblings" in body));
    assert.deepEqual(
      [first, ...(siblings ?? [])],
      sets.slice(0, n).map(({ recipeId, exclude }) => ({ recipeId, exclude })),
    );
  }
  const quote = familySelection(sets.slice(0, 2), sets[2]);
  sets[0].exclude.push("late");
  assert.deepEqual(quote.exclude, ["omitted-0"]);
});

const a = {
  recipeId: "H-1",
  classLabel: "5",
  language2: "Hindi",
  items: [
    { skuId: "R", quantity: 1, pricePaise: 19000 },
    { skuId: "M", quantity: 2, pricePaise: 22000 },
  ],
};
const b = { ...a, recipeId: "B-1", language2: "Bengali" };
const row = { ...a, eventId: "LV", quoteId: "Q", exclude: [], totalPaise: 63000 };
test("Extras require opt-in. Restore a basket only for its exact published contents", () => {
  const list = {
    ...a, recipeVersion: 3,
    items: [a.items[0], { ...a.items[1], optional: true, edition: "2027" }],
  };
  const saved = savedSelection(list, ["R"]);
  assert.deepEqual(initialExclusions(list), ["M"]);
  assert.deepEqual(readSelection(saved, list), ["R"]);
  for (const raw of [null, "{", "null", savedSelection(list, ["?"]), savedSelection(list, ["R", "R"])])
    assert.deepEqual(readSelection(raw, list), ["M"]);
  for (const other of [
    { ...list, recipeId: "another-school" },
    { ...list, recipeVersion: 4 },
    { ...list, items: [list.items[0], { ...list.items[1], edition: "2028" }] },
    { ...list, items: [list.items[0], { ...list.items[1], pricePaise: 50000 }] },
  ]) assert.deepEqual(readSelection(saved, other), ["M"]);
});
test("Quote checks include the final amount, editions, names, version and exclusion identity", () => {
  const list = { ...a, recipeVersion: 3 };
  const quote = { ...row, ...list, totalPaise: 63000 };
  assert(currentQuote(quote, "LV", list, []));
  const duplicate = { ...list, items: [list.items[0], list.items[0]] };
  assert(!currentQuote({ ...quote, totalPaise: 38000 }, "LV", duplicate, []));
  for (const change of [
    { totalPaise: 63001 },
    { totalPaise: undefined },
    { recipeVersion: 4 },
    ...[{ title: "Different" }, { edition: "New" }, { optional: true }].map((diff) =>
      ({ items: [{ ...list.items[0], ...diff }, list.items[1]] })),
  ]) assert(!currentQuote({ ...quote, ...change }, "LV", list, []));
  for (const exclude of [["R", "R"], ["unknown"]])
    assert(!currentQuote({ ...row, exclude }, "LV", a, exclude));
});
test("Selection counts copies, optional copies and deductions in paise", () => {
  const items = [a.items[0], { ...a.items[1], optional: true }];
  assert.deepEqual(selectionTotals(items, []), {
    copies: 3, optionalCopies: 2, skipped: 0, total: 63000, skippedPaise: 0,
  });
  assert.deepEqual(selectionTotals(items, ["M"]), {
    copies: 1, optionalCopies: 0, skipped: 2, total: 19000, skippedPaise: 44000,
  });
  assert.deepEqual(selectionTotals(items, ["M", "R"]), {
    copies: 0, optionalCopies: 0, skipped: 3, total: 0, skippedPaise: 63000,
  });
});
test("Class choices are in numeric order and removed items use the published titles", () => {
  assert.deepEqual(
    classChoices([{ classLabel: "10" }, { classLabel: "6" }, a, b]),
    ["5", "6", "10"],
  );
  assert.equal(
    removedTitles(["R", "N"], { items: [{ skuId: "R", title: "Reader" }] }),
    "Reader, N",
  );
});
test("One published list can be selected automatically, never guess a language", () => {
  assert.equal(resolveList([a], "5", "", "", "").recipe, a);
  assert.equal(resolveList([a, b], "5", "", "", "").recipe, undefined);
  assert.equal(resolveList([a, b], "5", "", "Bengali", "").recipe, b);
  assert.equal(resolveList([a, b], "6", "", "Hindi", "").recipe, undefined);
});
test("Section, academic year, and third language narrow the choice before a quote", () => {
  const lists = [
    { ...a, section: "A", academicYear: "2027-28", language3: "French" },
    { ...a, section: "A", academicYear: "2027-28", language3: "Sanskrit" },
    { ...a, section: "B", academicYear: "2026-27" },
  ];
  const first = resolveList(lists, "5", "", "", "");
  assert.equal(first.recipe, undefined);
  assert.equal(
    resolveList(lists, "5", first.variants[0], "", "").recipe,
    undefined,
  );
  assert.equal(
    resolveList(lists, "5", first.variants[0], "", "French").recipe,
    lists[0],
  );
  assert.equal(
    resolveList([a, { ...a, recipeId: "H-2" }], "5", "", "", "").ambiguous,
    true,
  );
});
test("A previously reviewed quote cannot be submitted after selection, price or quantity changes", () => {
  assert(currentQuote(row, "LV", a, []));
  for (const other of [
    b,
    undefined,
    { ...a, items: a.items.slice(1) },
    { ...a, items: a.items.map((i) => ({ ...i, quantity: 3 })) },
    { ...a, items: a.items.map((i) => ({ ...i, pricePaise: 1 })) },
  ]) {
    assert(!currentQuote(row, "LV", other, []));
  }
  assert(!currentQuote(row, "RV", a, []));
  assert(!currentQuote(row, "LV", a, ["M"]));
  assert(
    currentQuote(
      { ...row, items: a.items.slice(0, 1), exclude: ["M"], totalPaise: 19000 },
      "LV",
      a,
      ["M"],
    ),
  );
  assert(
    !currentQuote({ ...row, items: [], exclude: ["M", "R"] }, "LV", a, [
      "M",
      "R",
    ]),
  );
});
test("Review and pickup steps reflect actual server states", () => {
  assert.deepEqual(
    [
      "DRAFT",
      "REVISION_REQUIRED",
      "IN_REVIEW",
      "APPROVED",
      "FUNDED",
      "CLOSED",
    ].map(stage),
    [0, 1, 1, 2, 3, 3],
  );
});

test("Collection and store reject ambiguous language matches and price optional copies only on explicit inclusion", () => {
  const required = {skuId:"T",title:"Textbook",pricePaise:60000,quantity:1};
  const extra = {skuId:"X",title:"Practice book",pricePaise:3000,quantity:2,optional:true};
  const item = {recipeId:"grade5",recipeVersion:1,academicYear:"2026",classLabel:"5", language2:"Hindi",items:[required,extra]};
  const other = {...item,recipeId:"second-list"};
  const conflict=resolveList([item,other],"5","","Hindi","");
  assert.equal(conflict.ambiguous,true);
  assert.equal(conflict.recipe,undefined);
  const chosen=resolveList([item,{...other,language2:"Bengali"}],"5","","Hindi","").recipe;
  assert.equal(chosen,item);
  assert.deepEqual(initialExclusions(chosen),["X"]);
  assert.equal(selectionTotals(chosen.items,initialExclusions(chosen)).total,60000);
  assert.equal(selectionTotals(chosen.items,[]).total,66000);
  assert.equal(selectionTotals(chosen.items,["T","X"]).copies,0);
});


test("A lost draft response is retried deliberately with the same guest and key", async t => {
  const draft = { current: null };
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url, key: init.headers["Idempotency-Key"], body: JSON.parse(init.body) });
    if (calls.length === 1) return Response.json({ requestId: init.headers["X-Request-ID"], code: "AUTH", message: "AUTH", retryable: false }, { status: 401 });
    if (calls.length === 2) return Response.json({ requestId: init.headers["X-Request-ID"] });
    if (calls.length === 3) throw new TypeError("connection interrupted");
    return Response.json({ requestId: init.headers["X-Request-ID"], id: "same-order" });
  });
  await assert.rejects(() => requests.requestDraft(draft, "A"), /connection interrupted/);
  assert.equal(calls.length, 3);
  assert.equal((await requests.requestDraft(draft, "A")).id, "same-order");
  assert.deepEqual(calls.map(c => c.url.split("/").pop()), ["orders", "sessions", "orders", "orders"]);
  assert.deepEqual(calls[0], calls[2]);
  assert.deepEqual(calls[2], calls[3]);
  assert.equal(draft.current, null);
  await requests.requestDraft(draft, "B");
  assert.notEqual(calls[3].key, calls[4].key);
  assert.deepEqual(calls[4].body, { eventId: "B" });
});

test("A failed draft cannot replace a known family's session or retry on a server error", async t => {
  const draft = { current: null };
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push([url, init.headers["Idempotency-Key"]]);
    return Response.json({ requestId: init.headers["X-Request-ID"], code: "UNAVAILABLE", message: "UNAVAILABLE", retryable: calls.length !== 1 }, { status: calls.length === 1 ? 401 : 503 });
  });
  await assert.rejects(() => requests.requestDraft(draft, "A", true), { status: 401 });
  await assert.rejects(() => requests.requestDraft(draft, "B"), { status: 503 });
  assert.equal(calls.length, 2);
  assert.ok(calls.every(([url]) => url.endsWith("/guest/orders")));
  assert.notEqual(calls[0][1], calls[1][1]);
});

test("The web client aborts stalled reads and propagates a caller cancellation", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const signals = [];
  t.mock.method(globalThis, "fetch", (_, { signal }) => {
    signals.push(signal);
    return new Promise((resolve, reject) => {
      if (signal.aborted) reject(signal.reason);
      else signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  });
  const read = requests.call("events");
  t.mock.timers.tick(14999);
  assert.equal(signals[0].aborted, false);
  t.mock.timers.tick(1);
  await assert.rejects(read, { name: "AbortError" });
  const controller = new AbortController();
  const cancelled = requests.call("events", { signal: controller.signal });
  controller.abort();
  await assert.rejects(cancelled, { name: "AbortError" });
  await assert.rejects(requests.call("events", { signal: controller.signal }), { name: "AbortError" });
  assert.equal(signals.length, 3);
});

test("A transferred order retires only its own references and expiry clears the family but keeps language", t => {
  const left = "00000000-0000-4000-8000-000000000001";
  const right = "00000000-0000-4000-8000-000000000002";
  const cache = new Map([
    [familyKey, JSON.stringify(["-".repeat(36), null, 5, left, left, right])], [ref, left],
    [basketKey, "private"], ["language", "bn"],
  ]);
  const previous = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: {
    getItem: key => cache.get(key) ?? null,
    setItem: (key, value) => cache.set(key, value),
    removeItem: key => cache.delete(key),
  }});
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "sessionStorage", previous);
    else delete globalThis.sessionStorage;
  });
  assert.equal(lostAccess({status:503}, left), undefined);
  assert.equal(cache.get(ref), left);
  assert.deepEqual(lostAccess({status:403}, right).remaining, [left]);
  assert.equal(cache.get(ref), left);
  assert.equal(cache.get(basketKey), "private");
  cache.set(familyKey, JSON.stringify([left, right]));
  assert.deepEqual(lostAccess({status:403}, left).remaining, [right]);
  assert.equal(cache.has(ref), false);
  assert.equal(cache.has(basketKey), false);
  cache.set(ref, right);
  assert.deepEqual(lostAccess({status:401}, right).remaining, []);
  assert.deepEqual([...cache.entries()], [["language", "bn"]]);
});
