import {test} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {promisify} from "node:util";
import {execFile} from "node:child_process";
import {existsSync} from "node:fs";
import {randomBytes} from "node:crypto";
import {sendSes} from "../scripts/ses-transport.mjs";

// No AWS profile, real address or external endpoint is used here.
test("installed CLI delivers the fixture only to loopback, handles rejection once and removes private input",async()=>{
  const token=randomBytes(32).toString("hex");
  const message={Source:"sender@example.invalid",Destination:{ToAddresses:["reader@example.invalid"]},
    Message:{Subject:{Data:"NBBH staff invitation"},Body:{Text:{Data:"https://staff.example.invalid/#invite="+token}}}};
  const requests=[];
  const server=createServer((req,res)=>{
    let raw="";
    req.on("data",chunk=>raw+=chunk);
    req.on("end",()=>{
      requests.push(new URLSearchParams(raw));
      const success=requests.length===1;
      res.writeHead(success?200:400,{"Content-Type":"text/xml"});
      res.end(success?
        '<SendEmailResponse xmlns="http://ses.amazonaws.com/doc/2010-12-01/"><SendEmailResult><MessageId>fixture-id</MessageId></SendEmailResult><ResponseMetadata><RequestId>fixture</RequestId></ResponseMetadata></SendEmailResponse>':
        '<ErrorResponse><Error><Type>Sender</Type><Code>MessageRejected</Code><Message>fixture rejected</Message></Error></ErrorResponse>');
    });
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const files=[];
  const run=async(exe,args,opts)=>{
    assert(!args.join(" ").includes(token));
    const path=args[args.indexOf("--cli-input-json")+1].slice(7);
    files.push(path);
    assert(existsSync(path));
    const env={...opts.env,AWS_CONFIG_FILE:path+".none",AWS_SHARED_CREDENTIALS_FILE:path+".none",
      AWS_ACCESS_KEY_ID:"example",AWS_SECRET_ACCESS_KEY:"example",AWS_EC2_METADATA_DISABLED:"true",
      NO_PROXY:"127.0.0.1"};
    for(const key of Object.keys(env))if(/^(https?_proxy|all_proxy|aws_profile|aws_default_profile|aws_session_token|aws_endpoint_url.*)$/i.test(key))delete env[key];
    return promisify(execFile)(exe,[...args,"--endpoint-url","http://127.0.0.1:"+server.address().port],{...opts,env}).catch(e=>{if(requests.length<2)console.error("Local fixture CLI",e.code,(e.stderr||"").replaceAll(token,"[omitted]").slice(-400));throw e});
  };
  try{
    assert.equal((await sendSes(message,run)).MessageId,"fixture-id");
    await assert.rejects(sendSes(message,run),/not confirmed/);
    assert.equal(requests.length,2);
    for(const body of requests){
      assert.equal(body.get("Action"),"SendEmail");
      assert.equal(body.get("Destination.ToAddresses.member.1"),"reader@example.invalid");
      assert(body.get("Message.Body.Text.Data")===message.Message.Body.Text.Data);
    }
    assert(files.every(path=>!existsSync(path)));
  }finally{server.close()}
});
