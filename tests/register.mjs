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
    collections: [{ loc: "LV", day: "2026-12-21", id: "X", amount: "19000", card: "0" }],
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
  schoolTabs((name, columns) => {
    const sheet=wb.addWorksheet(name);
    sheet.addRow(columns);
    return sheet;
  }, data);
  const week = wb.getWorksheet("Mon-Sat"),
    sun = wb.getWorksheet("Sunday exceptions");
  const labels = week.getRow(1).values;
  assert.equal(labels[15], "Cash INR");
  assert.equal(week.getCell("O8").value, 190);
  assert.equal(week.getCell("I8").value, 1);
  for (const label of ["Class 11", "Class LKG"]) {
    const col = labels.indexOf(label);
    assert(col > 16);
    assert.equal(week.getCell(8, col).value, 1);
    assert.equal(sun.getCell(2, col).value, label === "Class 11" ? 1 : 0);
  }
});
