import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mappingTemplate,
  readMappingTemplate,
  table,
  decode,
  suggest,
  mapRows,
} from "../packages/intake.ts";
test("imports keep text codes and normalize Indian grouping, quotes and paise", () => {
  const data = table(
    decode(
      Buffer.from(
        '\uFEFFPublisher Code\tBook Name\tSKU\tMRP\r\nP1\t"A ""Book"""\t001\t₹1,23,456.07',
        "utf16le",
      ),
    ),
  );
  const map = suggest(data.header);
  assert.equal(
    mapRows(data, map, "rupees").csv,
    'skuId,title,pricePaise,publisher\n001,"A ""Book""",12345607,P1',
  );
  assert.equal(mapRows(data, map, "paise").csv, "");
  assert.throws(() => table("sku,title,title,mrp\n1,x,x,5"));
  assert.throws(() => decode(Uint8Array.of(255, 45)));
});
test("Indic catalogue headings and amounts preserve text codes, exact currency and titles",()=>{
  for(const [headers,title,amount] of [
    ["पुस्तक कोड;शीर्षक;मूल्य;प्रकाशक कोड","कक्षा ५","₹१,२३,४५६.०७"],
    ["বইয়ের কোড;বইয়ের নাম;দাম;প্রকাশক কোড","শ্রেণি ৫","₹১,২৩,৪৫৬.০৭"]
  ]){
    const raw="\ufeffsep=;\r\n"+headers+"\r\n0007;"+title+";"+amount+";P09";
    const data=table(decode(Buffer.from(raw,"utf16le").swap16()));
    assert.equal(data.delimiter,";");
    assert.equal(mapRows(data,suggest(data.header),"rupees").csv.split("\n")[1],
      '0007,"'+title+'",12345607,P09');
    assert.throws(()=>table(raw,","),/conflicts/);
  }
  for(const amount of ["১2","१২","১২.৩৪৫","-১২","=১২"]){
    const data=table("SKU|title|MRP|publisher\n01|Title|"+amount+"|P2");
    assert.equal(mapRows(data,suggest(data.header),"rupees").csv,"");
  }
  assert.equal(suggest(["Title","शीर्षक","MRP","SKU","Publisher"]).title,-1);
});

test("invalid prices, active formula prefixes, duplicate SKU and repeated assignments block copy", () => {
  const data = table(
    "SKU;title;price;publisher\nT;=2+2;99.999;P1\nT;Other;7;P1",
  );
  const map = suggest(data.header);
  const result = mapRows(data, map, "rupees");
  assert.equal(result.errors.length, 2);
  assert.equal(result.csv, "");
  assert.equal(mapRows(data, { ...map, title: 0 }, "paise").csv, "");
});

test("reusable mappings carry only selected headings and currency, reject stale or extra fields", () => {
  const data = table(
    "SKU,Title,MRP,Publisher,Address\n001,PrivateTitle,10,PUB,PrivateData",
  );
  const template = mappingTemplate(data, suggest(data.header), "rupees");
  assert.ok(!/Private|Address/.test(template));
  const reordered = table("Title,SKU,Publisher,MRP\nPrivateTitle,001,PUB,10");
  const { mapping, unit } = readMappingTemplate(template, reordered);
  assert.equal(
    mapRows(reordered, mapping, unit).csv,
    mapRows(data, suggest(data.header), "rupees").csv,
  );
  for (const text of [
    template.replace("MRP", "Cost"),
    template.replace("MRP", "Title"),
    template.replace("rupees", "USD"),
    JSON.stringify({ ...JSON.parse(template), extra: 5 }),
  ])
    assert.throws(() => readMappingTemplate(text, data));
});

import {
  dbfRows,
  jsonRows,
  structured,
  asDelimited,
} from "../packages/source-table.ts";
import { officeParts } from "../packages/office-source.ts";
import { dbf, officeFixtures } from "./office-fixtures.mjs";
import JSZip from "jszip";
test("JSON Lines preserves precision, field order and leading codes without partial rows",()=>{
  const a='{"SKU":"0001","Title":"পাঠ","MRP":23.40,"Publisher":"P1"}';
  const b='{"Title":"हिन्दी","Publisher":"P2","MRP":25,"SKU":"0002"}';
  const input=structured(Buffer.from(a+"\r\n\n"+b),decode);
  assert.equal(input.format,"JSON Lines");
  assert.deepEqual(input.sheets[0].rows.slice(1),[["0001","পাঠ","23.40","P1"],["0002","हिन्दी","25","P2"]]);
  assert.equal(structured(Buffer.from(a),decode,true).sheets[0].rows.length,2);
  for(const text of [a+","+b,a+"\n"+b.slice(1),a+"\n"+b.replace("MRP","cost"),a+"\n"+b.replace("25","2e2"),a+"\n"+b.replace("25",'25,"MRP":12'),(a+"\n").repeat(5001)])
    assert.throws(()=>structured(Buffer.from(text),decode,true));
});

test("structured import preserves decimal text and rejects ambiguity and nested data", () => {
  const input =
    '{"items":[{"SKU":"0007","Title":"First","MRP":100.30,"Publisher":"P1"},{"Publisher":"P2","SKU":"0008","MRP":20,"Title":"Second"}]}';
  const sheet = structured(Buffer.from(input), decode).sheets[0];
  assert.deepEqual(sheet.rows[1], ["0007", "First", "100.30", "P1"]);
  const flat = table(asDelimited(sheet.rows), ",");
  assert.equal(
    mapRows(flat, suggest(flat.header), "rupees").csv.split("\n").at(-1),
    '0008,"Second",2000,P2',
  );
  for (const bad of [
    input.replace('"0007"', '{"a":"b"}'),
    input.replace('"0008"', "2e17"),
    input.replace('"0008"', '"0008","\\u0053KU":"two"'),
    input.replace('"P1"', '"P1","other":4'),
    input + "{}",
    input.replace('"First"', '"First",'),
    input.replace("items", "constructor"),
  ])
    assert.throws(() => jsonRows(bad));
  assert.throws(() => asDelimited(sheet.rows, 1, 4));
  assert.throws(() => asDelimited(sheet.rows, 2, 2));
});
test("dBASE III recognizes deleted flags and checks lengths and unsupported memo columns", () => {
  const data = dbf(),
    s = dbfRows(data).sheets[0];
  assert.equal(s.rows.length, 2);
  assert.equal(s.rows[1][0], "0008");
  assert.equal(s.warnings.length, 1);
  for (const [i, v] of [
    [0, 131],
    [8, 12],
    [14, 1],
    [15, 1],
    [43, 77],
    [48, 14],
    [161, 0],
  ]) {
    const b = Buffer.from(data);
    b[i] = v;
    assert.throws(() => dbfRows(b));
  }
  assert.throws(() => dbfRows(data.subarray(0, data.length - 2)));
});
test("office reader bounds the archive, rejects active members, bad CRC and truncated input", async () => {
  const z = new JSZip();
  z.file("sample.xml", "hello");
  const data = await z.generateAsync({ type: "uint8array" });
  assert.equal((await officeParts(data))("sample.xml"), "hello");
  for (const index of [14,18,22]) {
    const mismatched = data.slice();
    mismatched[index] ^= 1;
    await assert.rejects(officeParts(mismatched));
  }
  const streamed = await z.generateAsync({ type: "uint8array", streamFiles: true });
  assert.equal((await officeParts(streamed))("sample.xml"),"hello");
  const corrupt = data.slice();
  corrupt[40] ^= 1;
  await assert.rejects(officeParts(corrupt));
  await assert.rejects(officeParts(data.slice(1)));
  for (const name of [
    "xl/vbaProject.bin",
    "xl/externalLinks/a.xml",
    "../outside",
  ]) {
    const unsafe = new JSZip();
    unsafe.file(name, "stop");
    await assert.rejects(
      officeParts(await unsafe.generateAsync({ type: "uint8array" })),
    );
  }
  const bomb = new JSZip();
  bomb.file("sheet.xml", "a".repeat(80000));
  await assert.rejects(
    officeParts(
      await bomb.generateAsync({ type: "uint8array", compression: "DEFLATE" }),
    ),
  );
  const compressed = (await officeFixtures()).find(([n]) => n === "ODS")[1];
  assert.match((await officeParts(compressed))("content.xml"), /Legacy title/);
});

import { mapControl, proposeColumns } from "../packages/control-mapping.ts";
test("current invoice mapping keeps exact advance and trade references with explicit amount units", () => {
  const data = table(
    "ref,deposit reference,trade reference,amountPaise\nUSE-1,DEP-2,0004,4500",
  );
  const map = proposeColumns("APPLY_INVOICE", data.header);
  assert.match(
    mapControl(data, "APPLY_INVOICE", map, "paise").csv,
    /APPLY_INVOICE,"USE-1","DEP-2","0004","4500"/,
  );
  assert.equal(
    proposeColumns("APPLY_INVOICE", [...data.header, "purchase reference"])
      .item,
    -1,
  );
});
test("legacy mapping separates party type from source format, requires units and blocks ambiguous records", () => {
  const source = table(
    'sku,site,ref,qty,balance\n0001,shop,INV-1,4,"1,23,456.78"',
  );
  const selection = proposeColumns("STOCK", source.header);
  const map = (data = source, unit = "rupees") =>
    mapControl(data, "STOCK", selection, unit);
  assert.equal(map(source, "").csv, "");
  assert.equal(map(source, "paise").csv, "");
  assert.match(map().csv, /STOCK,"0001","shop","INV-1","4","12345678"/);
  assert.equal(
    map({ ...source, rows: [...source.rows, ...source.rows] }).csv,
    "",
  );
  const supplier = table(
    "name,revision,contact,supplier code\nNew Books,0,,NEWBOOKS",
  );
  const guess = proposeColumns("SUPPLIER", supplier.header);
  assert.match(
    mapControl(supplier, "SUPPLIER", guess, "").csv,
    /SUPPLIER,"NEWBOOKS","New Books"/,
  );
  assert.equal(
    mapControl(supplier, "SUPPLIER", { ...guess, revision: guess.code }, "")
      .csv,
    "",
  );
  const mismatch = table(
    "kind,code,label,revision,contact\nCUSTOMER,ABC,New Books,0,",
  );
  assert.equal(
    mapControl(
      mismatch,
      "SUPPLIER",
      proposeColumns("SUPPLIER", mismatch.header),
      "",
    ).csv,
    "",
  );
  const spaced = table('" Kind ",code,label,revision,contact\nCUSTOMER,ABC,New Books,0,');
  assert.equal(mapControl(spaced,"SUPPLIER",proposeColumns("SUPPLIER",spaced.header),"").csv,"");
  for (const label of ["＝Formula", "Book\u202eName"]) {
    const copy = structuredClone(supplier);
    copy.rows[0][0] = label;
    assert.equal(mapControl(copy,"SUPPLIER",guess,"").csv,"");
  }
  const bank = table(
    "kind,account alias,site,ref,amount,revision\nBANK,MAIN,shop,OPEN1,0,1",
  );
  assert.match(
    mapControl(bank, "BANK", proposeColumns("BANK", bank.header), "paise").csv,
    /BANK,"MAIN","shop","OPEN1","0","1"/,
  );
  const bad = table(
    "kind,account alias,site,ref,amount,revision\nBANK,MAIN,shop,OPEN1,1234567890123,1",
  );
  assert.equal(
    mapControl(bad, "BANK", proposeColumns("BANK", bad.header), "paise").csv,
    "",
  );
});

import {
  standardStatement,
  statementText,
  bankColumns,
  readStatement,
} from "../packages/statement-import.ts";
test("statement review preserves zeroes and ties out Indian grouping, split columns, paise and reversals", () => {
  const data = table(
    'Txn Date,UTR,Debit,Credit,ReversalOf\n29/02/2024,00012,,"1,02,000.01",\n02-03-2024,RET1,230.78,0,00012',
  );
  const options = {
    ...bankColumns(data.header),
    date: "DMY",
    rail: "UPI",
    unit: "rupees",
  };
  const rows = readStatement(data, options);
  assert.deepEqual(rows[0], {
    date: "2024-02-29",
    amountPaise: 10200001,
    direction: "IN",
    reference: "00012",
    rail: "UPI",
  });
  assert.equal(rows[1].amountPaise, 23078);
  assert.deepEqual(standardStatement(statementText(rows)), rows);
  for (const opts of [
    { unit: "" },
    { date: "ISO" },
    { rail: "column" },
    { columns: { ...options.columns, credit: 2 } },
  ])
    assert.throws(() => readStatement(data, { ...options, ...opts }));
  for (const [i, v] of [
    [0, "31/02/2026"],
    [1, "ret1"],
    [1, "=FORMULA"],
    [2, "1"],
    [3, "0"],
    [3, "-1"],
    [3, "1.999"],
    [4, "prior"],
  ]) {
    const copy = structuredClone(data);
    copy.rows[0][i] = v;
    assert.throws(() => readStatement(copy, options));
  }
  const ambiguous = table("date,rail,reference,amount,direction,reversalOf,originalReference\n2026-01-01,UPI,RT1,125,OUT,TX1,TX2");
  const opts = { ...bankColumns(ambiguous.header), unit: "paise" };
  assert.throws(() => readStatement(ambiguous, opts), /distinct column/);
  opts.columns.reversalOf = 6;
  assert.equal(readStatement(ambiguous, opts)[0].reversalOf, "TX2");
  for (const [i, v] of [[0,"0000-01-01"],[2,"ß1"],[6,"ß2"]]) {
    const copy = structuredClone(ambiguous);
    copy.rows[0][i] = v;
    assert.throws(() => readStatement(copy, opts));
  }
  const single = table(
    "date,rail,transactionid,amountPaise,drcr\n2026-01-01,bank,original,125,cr",
  );
  assert.equal(
    readStatement(single, { ...bankColumns(single.header), unit: "paise" })[0]
      .amountPaise,
    125,
  );
});

test("statement preview uses India midnight and flags the affected record", () => {
  const data = table(
    "Txn Date,UTR,Debit,Credit\n02/01/2026,CURRENT,10,\n03/01/2026,NEXT,,10",
  );
  const opts = { ...bankColumns(data.header), date: "DMY", rail: "BANK", unit: "rupees" };
  assert.throws(
    () => readStatement(data, opts, new Date("2026-01-02T18:29:59.999Z")),
    /record 2.*future/i,
  );
  assert.equal(readStatement(data, opts, new Date("2026-01-02T18:30:00Z")).length, 2);
  for (const date of ["0000-01-01", "9999-12-31"])
    assert.throws(
      () => standardStatement(
        "date,rail,direction,reference,amountINR,reversalOf\n" +
        date + ",BANK,IN,CHECK,1.20,",
      ),
      /record 1.*date/i,
    );
});

import { previewSupplierDebits, readStatement as supplierDebits, supplierHeader } from "../packages/supplierStatement.ts";
test("supplier previews use exact paise, the Indian booking day and API validation", () => {
  const debit = (index, amount = "1") =>
    '2026-01-02,Ref-' + index + ',SUNRISE,DEBIT,' + amount + ',INR,"ONE, TWO"';
  const sample = (...rows) => ["\uFEFF" + supplierHeader, ...rows].join("\r\n");
  const csv = sample(debit(0, "19000"),debit(1));
  const midnight = new Date("2026-01-01T18:30:00Z");
  assert.match(previewSupplierDebits(csv,new Date(+midnight-1)).error,/Future debit date/);
  assert.deepEqual(previewSupplierDebits(csv,midnight),{count:2,total:19001,period:"2026-01-02"});
  assert.equal(supplierDebits(csv)[0].invoice,"ONE, TWO");
  const maxRows=Array.from({length:200},(_,i)=>debit(i,"999999999999"));
  assert.equal(previewSupplierDebits(sample(...maxRows),midnight).total,199999999999800);
  for (const [source,code,status=422] of [
    [sample(...maxRows,debit(200)),"STATEMENT_TEMPLATE_REQUIRED"],
    [sample(debit(0),debit(0).toUpperCase()),"DUPLICATE_BANK_REFERENCE",409],
    [sample(debit(0,"1.25")),"INVALID_DEBIT_ROW_2"],
    [sample(debit(0,"0")),"INVALID_DEBIT_ROW_2"],
    [sample(debit(0).replace("DEBIT","CREDIT")),"INVALID_DEBIT_ROW_2"],
    [sample(debit(0).replace("2026-01","0000-01")),"INVALID_DEBIT_ROW_2"],
    [sample(debit(0).replace("2026-01-02","2026-02-29")),"INVALID_DEBIT_ROW_2"],
    [sample(debit(0).slice(0,-1)),"INVALID_STATEMENT_CSV"],
  ]){
    assert.throws(()=>supplierDebits(source),{code,status});
    const preview=previewSupplierDebits(source,midnight);
    assert.ok(preview.error);
    assert.doesNotMatch(preview.error,/SUNRISE|Ref-0/);
  }
});

test("preview flags case-only duplicates against the first source record",()=>{
  const header=["skuId","title","pricePaise","publisher"];
  const rows=["BK1","bk1","Bk1"].map(s=>[s,"Reader","300","P1"]);
  const {errors}=mapRows({header,rows,delimiter:","},Object.fromEntries(header.map((k,i)=>[k,i])),"paise");
  assert.equal(errors.length,2);
  assert.ok(errors.every(e=>e.includes("duplicate SKU from record 2")));
  for(const title of ["＝formula","text\u202e","text\u007f"]){
    const result=mapRows({header,rows:[["BK1",title,"300","P1"]],delimiter:","},
      Object.fromEntries(header.map((k,i)=>[k,i])),"paise");
    assert.match(result.errors[0],/title/);
  }
});
