import {execFileSync} from "node:child_process";
import assert from "node:assert/strict";
import {resolve} from "node:path";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";

const cwd=process.cwd();
// Exercise Metro's real file path as well as its byte-buffer lookup.
const assets = createRequire(import.meta.url)(resolve(cwd, "node_modules/metro/src/Assets.js"));
const testDir = mkdtempSync(resolve(tmpdir(), "nbbh-metro-"));
try {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+pTQAAAABJRU5ErkJggg==", "base64");
  const path = resolve(testDir, "sample.png");
  writeFileSync(path, png);
  assert.deepEqual(assets.getAssetSize("png", png, path), { width: 1, height: 1 });
  const asset = await assets.getAssetData(path, "sample.png", [], "android", "/assets");
  assert.equal(asset.width, 1);
  assert.equal(asset.height, 1);
} finally {
  rmSync(testDir, {recursive:true, force:true});
}
console.log("PASS Metro Android image dimensions from file and bytes");
const run=(api,channel="preview")=>JSON.parse(execFileSync(process.execPath,[resolve(cwd,"node_modules/expo/bin/cli"),"config","--type","introspect","--json"],{
  cwd,encoding:"utf8",env:{...process.env,NBBH_CHANNEL:channel,EXPO_PUBLIC_API:api,EXPO_NO_TELEMETRY:"1",EXPO_OFFLINE:"1"},stdio:["ignore","pipe","pipe"]
}));
assert.throws(()=>run("http://staff.example.invalid"));
assert.throws(()=>run("https://staff.nbbh.shop"));
assert.throws(()=>run("https://staff.staging.nbbh.shop.example.org"));
const profiles=JSON.parse(readFileSync(resolve(cwd,"eas.json"),"utf8")).build;
for(const channel of ["preview","production"]){
const api=channel==="production"?"https://staff.nbbh.shop":"https://staff.staging.nbbh.shop";
assert.equal(profiles[channel].channel,channel);
assert.equal(profiles[channel].env.NBBH_CHANNEL,channel);
assert.equal(profiles[channel].env.EXPO_PUBLIC_API,api);
const c=run(api,channel);
assert.equal(c.android.package,channel==="production"?"in.nbbh.counter":"in.nbbh.counter.preview");
assert.equal(c.updates.enabled,false);
const {manifest,gradleProperties}=c._internal.modResults.android;
const a=manifest.manifest.application[0].$;
assert.equal(String(a["android:allowBackup"]),"false");
const permissions=manifest.manifest["uses-permission"].map(p=>p.$["android:name"]);
for(const permission of ["USE_BIOMETRIC","USE_FINGERPRINT","CAMERA"])assert(permissions.includes("android.permission."+permission));
assert(!permissions.includes("android.permission.RECORD_AUDIO"));
assert(gradleProperties.some(p=>p.key==="expo.sqlite.useSQLCipher"&&p.value==="true"));
assert(!gradleProperties.some(p=>p.key==="expo.sqlite.useSQLCipher"&&p.value!=="true"));
}
assert.throws(()=>run("https://staff.staging.nbbh.shop","production"));
assert.throws(()=>run("https://staff.nbbh.shop/","production"));
console.log("PASS Expo Android preview and production configuration, biometric permissions, disabled backup, SQLCipher Gradle property, HTTPS and disabled OTA");
