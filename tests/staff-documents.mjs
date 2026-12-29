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
        if(op==="schoolExcel" && prev.name==="Scope")
          assert.equal(s.getCell("A2").value,lang==="hi"?"सभी आयोजन":"সব অনুষ্ঠান");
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
