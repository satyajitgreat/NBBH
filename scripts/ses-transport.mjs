import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {mkdtemp,writeFile,unlink,rmdir} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";

// The CLI needs a readable path. Keep activation links out of process arguments,
// shell history and diagnostics. On the staging operator use a private tmpfs.
export async function sendSes(message,execute=promisify(execFile)){
  const dir=await mkdtemp(join(tmpdir(),"nbbh-mail-"));
  const file=join(dir,"message.json");
  try{
    await writeFile(file,JSON.stringify(message),{flag:"wx",mode:0o600});
    const {stdout}=await execute("aws",["ses","send-email","--region","ap-south-1",
      "--cli-input-json","file://"+file,"--output","json","--no-cli-pager"],{
      encoding:"utf8",timeout:20000,windowsHide:true,
      env:{...process.env,AWS_MAX_ATTEMPTS:"1",AWS_CLI_AUTO_PROMPT:"off",AWS_IGNORE_CONFIGURED_ENDPOINT_URLS:"true"}
    });
    return JSON.parse(stdout);
  }catch{
    throw Error("SES delivery was not confirmed");
  }finally{
    await unlink(file).catch(e=>{if(e.code!=="ENOENT")throw e});
    await rmdir(dir);
  }
}
