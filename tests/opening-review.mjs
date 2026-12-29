import assert from "node:assert/strict";
import { test } from "node:test";
import { cutover } from "../scripts/cutover-review.mjs";
import { review } from "../scripts/opening-review.mjs";
const manifest = {
  source: "synthetic",
  cutoff: "2030-01-01T00:00:00+05:30",
  locations: [
    {
      location: "shop",
      stockUnits: 2,
      stockPaise: 14000,
      arPaise: 4321,
      apPaise: 900,
    },
  ],
};
const stock =
  "kind,location,code,reference,quantity,amountPaise\nSTOCK,shop,BK6,L1,2,14000";
const due =
  "kind,location,code,reference,amountPaise\nAR,shop,A,L2,4321\nAP,shop,B,L3,900";
test("opening tie-out is deterministic, fails on a one-paise mismatch and keeps a source fingerprint", () => {
  const report = review(manifest, [stock, due]);
  assert.equal(report.balanced, true);
  assert.deepEqual(report, review(manifest, [stock, due]));
  assert.equal(report.inputs[0].sha256.length, 64);
  assert.equal(
    review(manifest, [stock, due.replace("4321", "4322")]).balanced,
    false,
  );
});
test("repeated references across files, duplicate stock, unknown sites and malformed amounts stop review", () => {
  for (const data of [
    due,
    stock.replace("L1", "L4"),
    stock.replace("shop", "other"),
    stock.replace("14000", "1.40"),
  ])
    assert.throws(() => review(manifest, [stock, due, data]));
});

test("cutover groups reviewed aliases and flags source overlap, missing schools and one-paise errors", () => {
  const config = {
    statement: manifest,
    aliases: ["A", "B"].map((school) => ({ school, location: "shop" })),
    controls: [
      {
        location: "shop",
        date: "2026-05-09",
        cashPaise: 200,
        unverifiedUpiPaise: 4,
      },
    ],
  };
  const rows = ["A", "B"].map((school) => ({
    school,
    id: school,
    date: "2026-05-09",
    qty: Array(12).fill(0),
    cash: 1,
    upi: "0.02",
  }));
  const run = () => cutover(config, JSON.stringify(rows), [stock, due]);
  assert.deepEqual(run(), run());
  assert.equal(run().balanced, true);
  assert.equal(run().postingAllowed, false);
  rows[1].id = "L1";
  rows[0].upi = "0.01";
  assert.deepEqual(
    run().exceptions.map((x) => x.reason),
    ["OPENING_REFERENCE_OVERLAP", "DAILY_MISMATCH"],
  );
  config.aliases.pop();
  assert.ok(run().exceptions.some((x) => x.reason === "UNMAPPED"));
});

test("legacy totals cannot cross the opening instant even when independent totals agree",()=>{
  const config={
    statement:{...manifest,cutoff:"2026-05-08T18:30:00Z"},
    aliases:[{school:"A",location:"shop"}],
    controls:[{location:"shop",date:"2026-05-09",cashPaise:105,unverifiedUpiPaise:120}],
  };
  const raw="\uFEFF"+JSON.stringify([{school:"A",id:"007",date:"2026-05-09",
    cash:"1.05",upi:"1.2",qty:Array(12).fill(null)}]);
  const run=()=>cutover(config,raw,[stock,due]);
  assert.equal(run().balanced,false);
  assert.deepEqual(run().exceptions.map(x=>x.reason),["OUTSIDE_ARCHIVE_PERIOD"]);
  config.statement.cutoff="2026-05-09T00:00:00.000001+05:30";
  assert.deepEqual(run().exceptions.map(x=>x.reason),["PARTIAL_ARCHIVE_DAY"]);
  config.statement.cutoff="2026-05-08T18:30:00.000000Z";
  assert.deepEqual(run().exceptions.map(x=>x.reason),["OUTSIDE_ARCHIVE_PERIOD"]);
  for (const cutoff of ["0000-01-01T00:00:00Z","2026-05-10T00:00:00+16:00"])
    assert.throws(()=>review({...manifest,cutoff},[stock,due]));
  config.statement.cutoff="2026-05-09T14:30:00+05:30";
  assert.deepEqual(run().exceptions.map(x=>x.reason),["PARTIAL_ARCHIVE_DAY"]);
  config.statement.cutoff="2026-05-09T23:59:59.999999+05:30";
  assert.deepEqual(run().exceptions.map(x=>x.reason),["PARTIAL_ARCHIVE_DAY"]);
  config.statement.cutoff="2026-05-10T00:00:00+05:30";
  assert.equal(run().balanced,true);
  for (const token of ["1.05000000000000001", "1.05e0"]) {
    const invalid=cutover(config,raw.replace('"1.05"',token),[stock,due]);
    assert.equal(invalid.balanced,false);
    assert.deepEqual(invalid.exceptions[0].fields,["cash"]);
  }
  assert.equal(cutover(config,raw.replace('"1.05"',"1.0500"),[stock,due]).balanced,true);
  assert.throws(()=>review(manifest,[stock.replace("2,14000","3,14000"),due]),/fractional unit/);
});

test("cash reserves and bank aliases require explicit totals and unique initial postings", () => {
  const funds =
    "kind,location,code,reference,amountPaise,revision\nBANK,shop,Current,B1,1000,0\nCASH,shop,Reserve,C1,345,0";
  const totals = {
    ...manifest,
    locations: [{ ...manifest.locations[0], cashPaise: 345, bankPaise: 1000 }],
  };
  assert.equal(review(manifest, [stock, due, funds]).balanced, false);
  assert.equal(review(totals, [stock, due, funds]).balanced, true);
  assert.throws(() => review(totals, [funds.replace("345,0", "345,1")]));
  assert.throws(() => review(totals, [funds + "\nBANK,shop,current,B2,500,0"]));
});

test("customer deposits and supplier prepayments require separate independent control totals", () => {
  const extra =
    "kind,location,code,reference,amountPaise\nCUSTOMER_ADVANCE,shop,A,D1,3600\nSUPPLIER_ADVANCE,shop,B,D2,2500";
  const files = [stock, due, extra];
  assert.equal(review(manifest, files).balanced, false);
  const updated = {
    ...manifest,
    locations: [
      {
        ...manifest.locations[0],
        customerAdvancePaise: 3600,
        supplierAdvancePaise: 2500,
      },
    ],
  };
  assert.equal(review(updated, files).balanced, true);
  assert.equal(
    review(updated, [stock, due, extra.replace("3600", "3601")]).balanced,
    false,
  );
});
