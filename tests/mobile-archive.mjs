import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { verifyMobileArchive } from "../scripts/check-mobile-archive.mjs";

test("Android package requires just the referenced intact Hermes bundle", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "nbbh-export-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const dir = "_expo/static/js/android/";
  const bundle = dir + "index-" + "1".repeat(32) + ".hbc";
  const metadata = {
    version: 0,
    bundler: "metro",
    fileMetadata: { android: { bundle, assets: [] } },
  };
  const body = Buffer.alloc(256);
  body.writeBigUInt64LE(0x1f1903c103bc1fc6n);
  body.writeUInt32LE(96, 8);
  body.writeUInt32LE(body.length + 20, 32);
  body.write("http://10.0.2.2:4100", 150);
  const compile = data => Buffer.concat([data, createHash("sha1").update(data).digest()]);
  const bytes = compile(body);
  const archive = join(cwd, "mobile.tgz");
  mkdirSync(join(cwd, "dist", dir), { recursive: true });
  const check = (meta = JSON.stringify(metadata), data = bytes) => {
    writeFileSync(join(cwd, "dist/metadata.json"), meta);
    writeFileSync(join(cwd, "dist", bundle), data);
    execFileSync("tar", ["-czf", "mobile.tgz", "dist"], { cwd });
    verifyMobileArchive(archive);
  };
  check();
  const older = Buffer.from(body);
  older.writeUInt32LE(95, 8);
  assert.throws(() => check(undefined, compile(older)), /bytecode version/);
  const missing = Buffer.from(body);
  missing.fill(0, 150, 180);
  assert.throws(() => check(undefined, compile(missing)), /Missing emulator/);
  for (const origin of ["https://staff.nbbh.shop", "https://staff.staging.nbbh.shop"]) {
    const hosted = Buffer.from(body);
    hosted.write(origin, 180);
    assert.throws(() => check(undefined, compile(hosted)), /Hosted origin/);
  }
  assert.throws(
    () =>
      check(
        JSON.stringify(metadata).replace(
          '"metro"',
          '"other","bundler":"metro"',
        ),
      ),
    /Duplicate JSON/,
  );
  assert.throws(
    () => check(JSON.stringify(metadata).replace(bundle, "../other.hbc")),
    /bundle path/,
  );
  assert.throws(
    () =>
      check(JSON.stringify(metadata).replace("1".repeat(32), "2".repeat(32))),
    /contents/,
  );
  assert.throws(() => check(undefined, bytes.subarray(0, -1)), /length/);
  for (const [i, reason] of [
    [0, /magic/],
    [120, /checksum/],
    [275, /checksum/],
  ]) {
    const bad = Buffer.from(bytes);
    bad[i] ^= 1;
    assert.throws(() => check(undefined, bad), reason);
  }
  writeFileSync(join(cwd, "dist/unexpected.txt"), "stale");
  assert.throws(() => check(), /contents/);
});
