import {execFileSync} from "node:child_process";
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";

// Xpdf on Windows and Poppler on Linux both support actual input/output files.
export async function receiptText(pdf) {
  const dir=mkdtempSync(join(tmpdir(),"nbbh-receipt-"));
  const input=join(dir,"receipt.pdf"),output=join(dir,"receipt.txt");
  try {
    writeFileSync(input,Buffer.from(await pdf.arrayBuffer()),{flag:"wx",mode:0o600});
    execFileSync("pdftotext",[input,output],{windowsHide:true,timeout:20000});
    return readFileSync(output,"utf8");
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
}
