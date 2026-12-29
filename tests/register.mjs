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
    const sheet = wb.addWorksheet(name);
    sheet.addRow(columns);
    return sheet;
  }, data);
  assert.deepEqual(days[0].byClass, [
    { label: "5", full: 1, partial: 0 },
    { label: "LKG", full: 0, partial: 1 },
    { label: "11", full: 1, partial: 0 },
  ]);
  assert.deepEqual(days[1].byClass, []);
  assert.deepEqual(days[2].byClass, [{ label: "11", full: 1, partial: 0 }]);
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

test("A sibling's local class label is included when the family collected in one visit", async () => {
  const book = new Excel.Workbook();
  const event = "RV",
    day = "2026-12-21";
  const first = { classLabel: "5", exclude: [] };
  const data = {
    tickets: [
      {
        loc: event,
        day,
        number: "78",
        detail: {
          ...first,
          childGroups: [
            first,
            { classLabel: "LKG", exclude: ["ART"] },
            { classLabel: "11", exclude: [] },
          ],
        },
      },
    ],
    bags: [],
    collections: [
      { loc: event, day, id: "R78", amount: "15000", card: "5000" },
    ],
    returns: [],
    cancellations: [],
  };
  const days = schoolTabs((name, columns) => {
    const sheet = book.addWorksheet(name);
    sheet.addRow(columns);
    return sheet;
  }, data);
  assert.deepEqual(days[0].byClass, [
    { label: "5", full: 1, partial: 0 },
    { label: "LKG", full: 0, partial: 1 },
    { label: "11", full: 1, partial: 0 },
  ]);
  assert.equal(days[0].cash, 15000);
  assert.equal(days[0].card, 5000);
  const file = new Excel.Workbook();
  await file.xlsx.load(await book.xlsx.writeBuffer());
  const week = file.getWorksheet("Mon-Sat"),
    headers = week.getRow(1).values;
  assert.equal(week.getCell("O8").value, 150);
  assert.equal(week.getCell("P8").value, 0);
  assert.equal(file.getWorksheet("Collections").getCell("E2").value, 50);
  for (const label of ["5", "Class LKG", "Class 11"]) {
    const col = headers.indexOf(label);
    assert.ok(col > 0);
    assert.equal(week.getCell(8, col).value, 1);
  }
  assert.equal(file.getWorksheet("Full sets").rowCount, 3);
  assert.equal(file.getWorksheet("Partial sets").getCell("D2").value, "LKG");
});

test("refund-only day is valid, with gross receipts and disbursements counted separately", async () => {
  const { responses } = await import("../dist/packages/contracts/responses.js");
  const book = new Excel.Workbook();
  const loc = "RV",
    day = "2026-12-22";
  const data = {
    tickets: [],
    bags: [],
    collections: [
      {
        loc,
        day: "2026-12-21",
        id: "Payment",
        amount: "40000",
        card: "0",
        family_refund: false,
      },
      {
        loc,
        day,
        id: "Family refund",
        amount: "-20000",
        card: "0",
        family_refund: true,
      },
    ],
    returns: [],
    cancellations: [{ loc, day, amount: "5000" }],
  };
  const days = schoolTabs((name, columns) => {
    const sheet = book.addWorksheet(name);
    sheet.addRow(columns);
    return sheet;
  }, data);
  responses.schoolRegister.parse({ schools: [loc], days });
  assert.equal(days[0].cash, 40000);
  assert.equal(days[1].cash, 0);
  assert.equal(days[1].cancellations, 25000);
  assert.equal(days[1].cash - days[1].refunds - days[1].cancellations, -25000);
  assert.equal(book.getWorksheet("Collections").getCell("D3").value, -200);
  assert.equal(book.getWorksheet("Mon-Sat").getCell("O8").value, 200);
});

test("register preview and Excel reject year zero before querying PostgreSQL", async () => {
  const { schoolRegister } = await import("../dist/apps/api/schoolRegister.js");
  let reads = 0;
  const db = {
    all: async () => {
      reads++;
      return [];
    },
  };
  for (const download of [false, true]) {
    for (const query of [
      { start: "0000-01-01" },
      { end: "0000-12-31" },
      { start: "2026-02-01", end: "2026-01-31" },
    ]) {
      await assert.rejects(schoolRegister(db, query, download), {
        code: "INVALID_DATE_RANGE",
        status: 422,
      });
    }
  }
  assert.equal(reads, 0);
});
