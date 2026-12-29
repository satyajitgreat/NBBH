import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { reviewJson } from "./review-json.mjs";

// The counter currently has no external assets. Review the inventory if
// adding bundled assets or changing Expo's export layout.
export function verifyMobileArchive(path) {
  const archive = resolve(path);
  const tar = (flags, member, maxBuffer = 65536) =>
    execFileSync("tar", [flags, archive, ...(member ? [member] : [])], {
      timeout: 30000,
      maxBuffer,
    });
  const lines = (flags) =>
    tar(flags)
      .toString("utf8")
      .replace(/\r?\n$/, "")
      .split(/\r?\n/);
  const members = lines("-tzf");
  const modes = lines("-tvzf");
  assert.ok(
    members.length === modes.length &&
      modes.every((mode, i) =>
        mode.startsWith(members[i].endsWith("/") ? "d" : "-"),
      ),
    "Expected directories and regular files",
  );
  const meta = reviewJson(
    new TextDecoder("utf-8", { fatal: true }).decode(
      tar("-xOzf", "dist/metadata.json"),
    ),
  );
  const bundle = meta.fileMetadata.android.bundle;
  assert.match(
    bundle,
    /^_expo\/static\/js\/android\/index-[a-f0-9]{32}\.hbc$/,
    "Unexpected Android bundle path",
  );
  assert.deepEqual(meta, {
    version: 0,
    bundler: "metro",
    fileMetadata: { android: { bundle, assets: [] } },
  });
  assert.deepEqual(
    members.sort(),
    [
      "dist/",
      "dist/_expo/",
      "dist/_expo/static/",
      "dist/_expo/static/js/",
      "dist/_expo/static/js/android/",
      "dist/" + bundle,
      "dist/metadata.json",
    ].sort(),
    "Unexpected Android archive contents",
  );
  const bytes = tar("-xOzf", "dist/" + bundle, 32 * 1024 * 1024);
  assert.ok(
    bytes.length >= 128 && bytes.readBigUInt64LE() === 0x1f1903c103bc1fc6n,
    "Invalid Hermes magic",
  );
  assert.equal(
    bytes.readUInt32LE(32),
    bytes.length,
    "Incorrect Hermes file length",
  );
  assert.equal(bytes.readUInt32LE(8), 96, "Unexpected Hermes bytecode version");
  // Local artifacts must use the emulator endpoint. This is a packaging
  // sanity check, not proof of runtime behavior or deployment approval.
  assert.ok(bytes.includes("http://10.0.2.2:4100"), "Missing emulator origin");
  for (const origin of ["https://staff.nbbh.shop", "https://staff.staging.nbbh.shop"])
    assert.ok(!bytes.includes(origin), "Hosted origin in local bundle");
  // The compiler's format checksum detects accidental corruption. It cannot
  // authenticate an export or substitute for signed release evidence.
  const hash = createHash("sha1").update(bytes.subarray(0, -20)).digest();
  assert.ok(hash.equals(bytes.subarray(-20)), "Hermes checksum mismatch");
}

if (import.meta.main) {
  assert.equal(process.argv.length, 3);
  verifyMobileArchive(process.argv[2]);
  console.log("PASS Android archive structure and Hermes file checksum");
}
