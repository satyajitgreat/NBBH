import { test } from "node:test";
import assert from "node:assert/strict";
import Excel from "exceljs";
import { schoolTabs } from "../dist/apps/api/schoolRegister.js";
test("Weekly class register preserves original cash columns and counts locally named grades", () => {
  const wb = new Excel.Workbook();
  const data = {
    deliveries: [],
    dockIssues: [],
    waybills: [],
    supplierBalances: [],
    bankEvidence: [],
    bankUnmatched: [],
    shortageDrafts: [],
    incoming: [],
    drawers: [],
    reviews: [],
    notes: [],
    allocations: [],
    releases: [],
    pickups: [],
    cancellations: [],
    bags: [{ id: "NEW", label: "11" }],
    returns: [],
    trade: [],
    collections: [
      { loc: "LV", day: "2026-12-21", id: "X", amount: "10", card: "0" },
      { loc: "LV", day: "2026-12-22", id: "Y", amount: "20", card: "0" },
    ],
    tickets: [
      {
        loc: "LV",
        day: "2026-12-21",
        number: "1",
        detail: { classLabel: "5", exclude: [] },
      },
      {
        loc: "LV",
        day: "2026-12-21",
        number: "2",
        detail: { classLabel: "LKG", exclude: ["R"] },
      },
      {
        loc: "LV",
        day: "2026-12-21",
        number: "3",
        items: [{ bagId: "NEW", items: [] }],
      },
      {
        loc: "LV",
        day: "2026-12-27",
        number: "4",
        detail: { classLabel: "11", exclude: [] },
      },
    ],
  };
  const days = schoolTabs((name, columns) => {
    const sheet=wb.addWorksheet(name);
    sheet.addRow(columns);
    return sheet;
  }, data);
  assert.deepEqual(days[0].byClass, [
    { label: "5", full: 1, partial: 0 },
    { label: "LKG", full: 0, partial: 1 },
    { label: "11", full: 1, partial: 0 },
  ]);
  assert.deepEqual(days[1].byClass, []);
  assert.deepEqual(days[2].byClass, [{label: "11", full: 1, partial: 0}]);
  const week = wb.getWorksheet("Mon-Sat"),
    sun = wb.getWorksheet("Sunday exceptions");
  const labels = week.getRow(1).values;
  assert.equal(labels[15], "Cash INR");
  assert.equal(week.getCell("O8").value, 0.3);
  assert.equal(week.getCell("I8").value, 1);
  for (const label of ["Class 11", "Class LKG"]) {
    const col = labels.indexOf(label);
    assert(col > 16);
    assert.equal(week.getCell(8, col).value, 1);
    assert.equal(sun.getCell(2, col).value, label === "Class 11" ? 1 : 0);
  }
});
