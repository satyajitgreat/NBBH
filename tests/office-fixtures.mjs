import JSZip from "jszip";
import ExcelJS from "exceljs";
export function dbf() {
  const headers = ["SKU", "TITLE", "MRP", "PUBLISHER"];
  const h = 33 + 32 * headers.length,
    width = 1 + 12 * headers.length;
  const b = Buffer.alloc(h + width * 2 + 1);
  b[0] = 3;
  b.writeUInt32LE(2, 4);
  b.writeUInt16LE(h, 8);
  b.writeUInt16LE(width, 10);
  headers.forEach((key, i) => {
    const p = 32 + 32 * i;
    b.write(key, p);
    b[p + 11] = i === 2 ? 78 : 67;
    b[p + 16] = 12;
  });
  b[h - 1] = 13;
  b[h] = 32;
  b[h + width] = 42;
  b[b.length - 1] = 26;
  ["0008", "Legacy title", "145.20", "P1"].forEach((v, i) =>
    b.write(v.padEnd(12), h + 1 + i * 12),
  );
  return b;
}
export async function officeFixtures() {
  const rows = [
    ["SKU", "Title", "MRP", "Publisher"],
    ["0008", "Legacy title", "145.20", "P1"],
  ];
  const file = new ExcelJS.Workbook();
  const formula = file.addWorksheet("Computed");
  formula.addRows(rows);
  formula.getCell("C2").value = { formula: "1+2", result: 3 };
  const sheet = file.addWorksheet("Literal");
  sheet.addRow(["Preliminary"]);
  sheet.addRows(rows);
  sheet.addRow(["Total"]);
  for (const [name, fmt] of [
    ["Dates", "mm-dd-yy"],
    ["IDs", "000000"],
    ["Percent", "0%"],
  ]) {
    const formatted = file.addWorksheet(name);
    formatted.addRows(rows);
    formatted.getCell("A2").value = 8;
    formatted.getCell("A2").numFmt = fmt;
  }
  const result = [
    ["XLSX", Buffer.from(await file.xlsx.writeBuffer())],
    [
      "JSON Lines",
      Buffer.from(rows.slice(1).concat([["0009","Second","77","P2"]]).map(row=>
        JSON.stringify(Object.fromEntries(rows[0].map((k,i)=>[k,row[i]])))).join("\n")),
    ],
    [
      "Excel XML",
      Buffer.from('<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">'+
        '<Worksheet ss:Name="Books"><Table>'+rows.map(row=>'<Row>'+row.map((v,i)=>
          '<Cell ss:Index="'+(i+1)+'"><Data ss:Type="'+(v==="145.20"?"Number":"String")+'">'+v+'</Data></Cell>').join("")+'</Row>').join("")+
        '</Table></Worksheet></Workbook>'),
    ],
    [
      "JSON",
      Buffer.from(
        JSON.stringify({
          products: [
            Object.fromEntries(rows[0].map((k, i) => [k, rows[1][i]])),
          ],
        }),
      ),
    ],
    [
      "XML",
      Buffer.from(
        "<products><item>" +
          rows[0]
            .map((k, i) => "<" + k + ">" + rows[1][i] + "</" + k + ">")
            .join("") +
          "</item></products>",
      ),
    ],
    ["dBASE III", dbf()],
  ];
  for (const name of ["DOCX", "ODT", "ODS"]) {
    const z = new JSZip();
    if (name === "DOCX")
      z.file(
        "word/document.xml",
        '<w:document xmlns:w="urn:word"><w:body><w:tbl>' +
          rows
            .map(
              (r) =>
                "<w:tr>" +
                r
                  .map(
                    (v) =>
                      "<w:tc><w:p><w:r><w:t>" + v + "</w:t></w:r></w:p></w:tc>",
                  )
                  .join("") +
                "</w:tr>",
            )
            .join("") +
          "</w:tbl></w:body></w:document>",
      );
    else {
      z.file(
        "mimetype",
        "application/vnd.oasis.opendocument." +
          (name === "ODS" ? "spreadsheet" : "text"),
      );
      z.file(
        "content.xml",
        '<body xmlns:t="urn:test"><t:table>' +
          rows
            .map(
              (r) =>
                "<t:table-row>" +
                r
                  .map(
                    (v) => "<t:table-cell><t:p>" + v + "</t:p></t:table-cell>",
                  )
                  .join("") +
                "</t:table-row>",
            )
            .join("") +
          "</t:table></body>",
      );
    }
    result.push([
      name,
      await z.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }),
    ]);
  }
  return result;
}
