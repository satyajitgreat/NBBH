import { test } from "node:test";
import assert from "node:assert/strict";
import Excel from "exceljs";
import { schoolTabs } from "../dist/apps/api/schoolRegister.js";
test("legacy sibling tickets include every grade and distinguish unissued items", () => {
  const ticket = {loc:"A", day:"2026-12-22", number:"1", detail:{
    classLabel:"5", items:[{skuId:"A",quantity:1,released:true},{skuId:"B",quantity:2,issuedQuantity:1}],
    childGroups:[
      {classLabel:"5",exclude:[],items:[{skuId:"A",quantity:1}]},
      {classLabel:"Prep",exclude:[],items:[{skuId:"B",quantity:2}]},
    ],
  }};
  const days = schoolTabs(()=>undefined,{bags:[],tickets:[ticket],collections:[],returns:[]});
  assert.deepEqual(days[0].byClass, [
    {label:"5",full:1,partial:0},
    {label:"Prep",full:0,partial:1},
  ]);
});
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

test("Sunday exceptions include card-only, loose and refund-only days outside weekly totals", () => {
  const wb = new Excel.Workbook();
  const days = schoolTabs((name, columns) => {
    const sheet=wb.addWorksheet(name);
    sheet.addRow(columns);
    return sheet;
  }, {
    bags: [],
    tickets: [{loc:"A",day:"2026-12-27",number:"1",items:[{items:[{skuId:"BOOK",quantity:3,disposition:"HAND_OVER"}]}]}],
    collections: [
      {loc:"A",day:"2026-12-26",id:"X",amount:101,card:55},
      {loc:"A",day:"2026-12-27",id:"Y",amount:0,card:900},
      {loc:"B",day:"2026-12-27",id:"Z",amount:0,card:601},
    ],
    returns: [
      {loc:"A",day:"2026-12-26",amount:11},
      {loc:"C",day:"2026-12-27",amount:12},
      {loc:"shop",day:"2026-12-27",amount:44,is_school:false},
    ],
    cancellations: [{loc:"D",day:"2026-12-27",amount:42}],
  });
  const week=wb.getWorksheet("Mon-Sat"), sun=wb.getWorksheet("Sunday exceptions");
  assert.equal(days.length,5);
  assert.deepEqual(week.getRow(8).values.slice(15),[1.01,0,0.55,0,0.11,0,0.90]);
  assert.equal(sun.rowCount,5);
  const rows=Object.fromEntries(sun.getSheetValues().slice(2).map(r=>[r[1],r.slice(15)]));
  assert.deepEqual(rows,{
    A:[0,0,9,3,0,0,0],B:[0,0,6.01,0,0,0,0],
    C:[0,0,0,0,0.12,0,-0.12],D:[0,0,0,0,0,0.42,-0.42],
  });
});

test("Sunday-only export keeps zero-net receipts and custom classes without a weekly total", () => {
  const wb = new Excel.Workbook();
  const day = "2026-12-27";
  schoolTabs((name, columns) => {
    const sheet = wb.addWorksheet(name);
    sheet.addRow(columns);
    return sheet;
  }, {
    bags: [],
    tickets: [{loc:"A", day, number:"1", detail:{classLabel:"Prep",exclude:[]}}],
    collections: [
      {loc:"A", day, id:"X", amount:0, card:303},
      {loc:"B", day, id:"Y", amount:100, card:0},
      {loc:"B", day, id:"Z", amount:-100, card:0},
    ],
    returns: [],
    cancellations: [],
  }, {start:day,end:day});
  assert.equal(wb.getWorksheet("Mon-Sat").rowCount,1);
  const sunday = wb.getWorksheet("Sunday exceptions");
  assert.equal(sunday.rowCount,3);
  assert.deepEqual(sunday.getRow(2).values.slice(15),[0,0,1,3.03,0,0,0,0]);
  assert.deepEqual(sunday.getRow(3).values.slice(15),[0,0,0,0,0,0,0,0]);
});
