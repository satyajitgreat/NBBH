import { test } from "node:test";
import assert from "node:assert/strict";
import {
  resolveList,
  currentQuote,
  stage,
  classChoices,
  removedTitles,
  selectionTotals,
} from "../apps/customer/selection.ts";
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
const row = { ...a, eventId: "LV", quoteId: "Q", exclude: [] };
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
      { ...row, items: a.items.slice(0, 1), exclude: ["M"] },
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
