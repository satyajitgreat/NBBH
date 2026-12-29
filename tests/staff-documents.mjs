import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import Excel from "exceljs";
import {call} from "../packages/api-client/index.ts";
import {reportLanguage} from "../dist/apps/api/reportLanguage.js";

assert.equal(process.env.APP_ENV,"test");
const base="http://127.0.0.1:4100";
const {admin:password}=JSON.parse(readFileSync(".local/test/users.json"));
const {token}=await call("login",{base,body:{userId:"admin",password}});
const file=async(op,query)=>{
  const blob=await call(op,{base,token,query});
  const wb=new Excel.Workbook();
  await wb.xlsx.load(await blob.arrayBuffer());
  return wb;
};

for(const op of ["excel","schoolExcel","profitExcel","paymentExcel","financialExcel"]){
  test(op+" translates headings without changing amounts or scope",async()=>{
    const query=op==="excel"?{}:{start:"2020-01-01",end:"2099-12-31"};
    const original=await file(op,query);
    await assert.rejects(file(op,{...query,lang:"fr"}),{status:422});
    for(const lang of ["hi","bn"]){
      const wb=await file(op,{...query,lang});
      assert.equal(wb.worksheets.length,original.worksheets.length);
      for(const [i,s] of wb.worksheets.entries()){
        assert.match(s.name,lang==="hi"?/[\u0900-\u097f]/:/[\u0980-\u09ff]/);
        const prev=original.worksheets[i];
        assert.equal(s.rowCount,prev.rowCount,s.name);
        if(op==="schoolExcel" && prev.name==="Scope"){
          assert.equal(prev.getCell("A2").value,"All events");
          assert.equal(s.getCell("A2").value,lang==="hi"?"सभी आयोजन":"সব অনুষ্ঠান");
          const note=prev.getColumn(1).values.findIndex(v=>String(v).startsWith("Daily cash shows gross receipts."));
          assert.ok(note>2,"School register must explain which amounts include refunds");
          const guidance=s.getCell(note,1).text;
          assert.match(guidance,lang==="hi"?/दोबारा न घटाएँ/:/আবার বিয়োগ করবেন না/);
          for(const address of ["B2","C2"])
            assert.equal(s.getCell(address).value,prev.getCell(address).value);
        }
        if(["Scope","Control"].includes(prev.name))continue;
        prev.getRow(1).eachCell((cell,j)=>{
          const text=String(cell.value);
          if(!/^(SKU|sku|id|ID|PO|LR|INR|SHA-256|UPI INR|ERP INR|MRP INR|Nur [12]|[0-9+-]+)$/.test(text))
            assert.notEqual(s.getCell(1,j).value,text,prev.name+" / "+text);
        });
        prev.eachRow((row,r)=>row.eachCell((cell,c)=>{
          if(typeof cell.value==="number")assert.equal(s.getCell(r,c).value,cell.value,prev.name);
        }));
      }
    }
  });
}
test("names matching labels and numeric identifiers remain unchanged",()=>{
  const wb=new Excel.Workbook();
  const s=wb.addWorksheet("Payments");
  s.addRows([["Reference","Amount INR"],["Cash",12.5],["00012",1]]);
  reportLanguage(wb,"hi");
  assert.equal(s.getCell("A2").value,"Cash");
  assert.equal(s.getCell("A3").value,"00012");
  assert.equal(s.getCell("B2").value,12.5);
});

for(const lang of ["hi","bn"]){
  test("school guidance preserves school, refund case and signed collection in "+lang,()=>{
    const wb=new Excel.Workbook();
    const scope=wb.addWorksheet("Scope");
    scope.addRows([["School","From IST","Through IST"],["Cash","2026-01-01","2026-12-31"],["Snapshot IST","2026-12-28 12:00:00"]]);
    const refunds=wb.addWorksheet("Pickup refunds");
    refunds.addRows([["Family refund case","Refund INR"],["00012",45.25],["Cash",3]]);
    const collections=wb.addWorksheet("Collections");
    collections.addRows([["School","Cash INR"],["Cash",-45.25]]);
    reportLanguage(wb,lang);
    assert.match(refunds.getCell("A1").text,lang==="hi"?/धनवापसी/:/অর্থফেরত/);
    assert.equal(scope.getCell("A2").value,"Cash");
    assert.equal(scope.getCell("B3").value,"2026-12-28 12:00:00");
    assert.equal(refunds.getCell("A2").value,"00012");
    assert.equal(refunds.getCell("A3").value,"Cash");
    assert.equal(refunds.getCell("B2").value,45.25);
    assert.equal(collections.getCell("A2").value,"Cash");
    assert.equal(collections.getCell("B2").value,-45.25);
  });
}
