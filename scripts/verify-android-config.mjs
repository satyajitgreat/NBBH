import {execFileSync} from "node:child_process";
import assert from "node:assert/strict";
import {resolve} from "node:path";
const cwd=process.cwd();
const run=api=>JSON.parse(execFileSync(process.execPath,[resolve(cwd,"node_modules/expo/bin/cli"),"config","--type","introspect","--json"],{
  cwd,encoding:"utf8",env:{...process.env,NBBH_CHANNEL:"preview",EXPO_PUBLIC_API:api,EXPO_NO_TELEMETRY:"1",EXPO_OFFLINE:"1"},stdio:["ignore","pipe","pipe"]
}));
assert.throws(()=>run("http://staff.example.invalid"));
assert.throws(()=>run("https://staff.nbbh.shop"));
assert.throws(()=>run("https://staff.staging.nbbh.shop.example.org"));
const c=run("https://staff.staging.nbbh.shop");
assert.equal(c.android.package,"in.nbbh.counter.preview");
assert.equal(c.updates.enabled,false);
const {manifest,gradleProperties}=c._internal.modResults.android;
const a=manifest.manifest.application[0].$;
assert.equal(String(a["android:allowBackup"]),"false");
const permissions=manifest.manifest["uses-permission"].map(p=>p.$["android:name"]);
for(const permission of ["USE_BIOMETRIC","USE_FINGERPRINT","CAMERA"])assert(permissions.includes("android.permission."+permission));
assert(!permissions.includes("android.permission.RECORD_AUDIO"));
assert(gradleProperties.some(p=>p.key==="expo.sqlite.useSQLCipher"&&p.value==="true"));
console.log("PASS Expo Android preview configuration, biometric permissions, disabled backup, SQLCipher Gradle property, HTTPS and disabled OTA");
