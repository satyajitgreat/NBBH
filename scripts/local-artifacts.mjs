import { verifyLock, verifyTree } from "./check-locks.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { migrationPlan } from "../database/migrations.mjs";
import { readEvidence, reviewJson } from "./review-json.mjs";

// Keep the original build identity and digests in the build process until
// the manifest is written. A later file swap must not become a new baseline.
export function verifyBuildReceipt(
  revision,
  current,
  changes,
  recorded,
  files,
) {
  assert.match(revision, /^[a-f0-9]{40}$/);
  assert.equal(current, revision, "Source revision changed during build");
  assert.equal(changes, "", "Source tree changed during build");
  const names = ["admin.tgz", "customer.tgz", "mobile.tgz", "server.tgz"];
  assert.equal(recorded.length, names.length, "Missing bundle receipts");
  for (const [i, name] of names.entries()) {
    assert.match(recorded[i], /^[a-f0-9]{64}$/);
    assert.equal(
      files[name],
      recorded[i],
      "Bundle changed during build: " + name,
    );
  }
}

export function verifyInputs(text, files, read = readFileSync) {
  const expected = files
    .map(
      (path) =>
        createHash("sha256").update(read(path)).digest("hex") +
        "  " +
        path +
        "\n",
    )
    .join("");
  assert.ok(text === expected, "Release inputs do not match the build");
}

// Compare with npm's installed inventory. Optional native binaries vary by
// build platform and several bundled modules have no separate CycloneDX hash.
export function verifyInventory(bom, lock) {
  assert.equal(bom.bomFormat, "CycloneDX");
  const root = lock.name + "@" + lock.version;
  const project = bom.metadata.component;
  assert.equal(project["bom-ref"], root);
  assert.equal(project.purl, "pkg:npm/" + root.replace(/^@/, "%40"));
  assert.equal(project.scope, "required");
  assert.equal(project.version, lock.version);
  const refs = new Set();
  const ids = new Map([["", root]]);
  const pins = new Map();
  const required = new Set();
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (!path) continue;
    const name = entry.name ?? path.split("node_modules/").at(-1);
    const id = name + "@" + entry.version;
    const pin = pins.get(id) ?? {
      integrity: entry.integrity,
      resolved: entry.resolved,
      scopes: new Set(),
    };
    assert.equal(pin.integrity, entry.integrity, id);
    assert.equal(pin.resolved, entry.resolved, id);
    pin.scopes.add(
      entry.optional || entry.devOptional ? "optional" : "required",
    );
    // npm's lock-only inventory marks development tools optional, while
    // the installed inventory can mark the same tools required.
    if (entry.dev) pin.scopes.add("optional");
    ids.set(path, id);
    pins.set(id, pin);
    if (!entry.optional && !entry.devOptional) required.add(id);
  }
  for (const item of bom.components) {
    const id = item["bom-ref"];
    assert.equal(id, item.name + "@" + item.version);
    assert.ok(
      pins.has(id) && !refs.has(id),
      "Unexpected inventory component: " + id,
    );
    refs.add(id);
    const pin = pins.get(id);
    assert.equal(item.type, "library", id);
    assert.equal(item.purl, "pkg:npm/" + id.replace(/^@/, "%40"), id);
    assert.ok(pin.scopes.has(item.scope), "Unexpected inventory scope: " + id);
    const sources = (item.externalReferences ?? []).filter(
      (link) => link.type === "distribution",
    );
    assert.deepEqual(
      sources.map((link) => link.url),
      pin.resolved ? [pin.resolved] : [],
      "Inventory distribution mismatch: " + id,
    );
    const hashes = item.hashes ?? [];
    assert.ok(Array.isArray(hashes));
    assert.equal(
      hashes.length,
      pin.integrity ? 1 : 0,
      "Inventory hash count: " + id,
    );
    if (pin.integrity) {
      assert.equal(hashes[0].alg, "SHA-512", id);
      const expected = Buffer.from(pin.integrity.slice(7), "base64").toString(
        "hex",
      );
      assert.equal(
        hashes[0].content.toLowerCase(),
        expected,
        "Inventory hash mismatch: " + id,
      );
    }
  }
  for (const id of required)
    assert.ok(refs.has(id), "Missing inventory component: " + id);
  // npm merges instances of the same package version into a single BOM
  // reference, including aliases. Compare the union of their resolved edges.
  const expected = new Map([root, ...refs].map((id) => [id, new Set()]));
  verifyTree(lock.packages, (path, key, optional) => {
    const source = ids.get(path),
      target = ids.get(key);
    if (!expected.has(source)) return;
    if (!refs.has(target)) {
      assert.ok(
        optional,
        "Missing inventory dependency: " + source + " -> " + target,
      );
      return;
    }
    expected.get(source).add(target);
  });
  const remaining = new Set(expected.keys());
  for (const { ref, dependsOn } of bom.dependencies) {
    assert.ok(remaining.delete(ref), "Unexpected inventory node: " + ref);
    assert.ok(Array.isArray(dependsOn));
    const edges = new Set(dependsOn);
    assert.equal(
      edges.size,
      dependsOn.length,
      "Duplicate inventory dependency: " + ref,
    );
    assert.deepEqual(
      edges,
      expected.get(ref),
      "Incorrect inventory dependencies: " + ref,
    );
  }
  assert.equal(remaining.size, 0, "Missing inventory nodes");
  const reachable = new Set([root]);
  for (const id of reachable)
    for (const next of expected.get(id)) reachable.add(next);
  assert.equal(
    reachable.size,
    expected.size,
    "Disconnected inventory components",
  );
}

export function verifyLocalArtifacts(dir) {
  const read = (path) => reviewJson(readEvidence(path));
  verifyInputs(readEvidence(dir + "inputs.sha256"), [
    "package.json",
    "package-lock.json",
    "apps/mobile/package.json",
    "apps/mobile/package-lock.json",
    "apps/mobile/metro-assets.mjs",
    ...migrationPlan([]).map(({ name }) => "database/" + name),
    "packages/contracts/openapi.yaml",
  ]);
  for (const [name, base] of [
    ["server", ""],
    ["mobile", "apps/mobile/"],
  ]) {
    const lock = read(base + "package-lock.json");
    verifyLock(read(base + "package.json"), lock);
    verifyInventory(read(dir + name + ".cdx.json"), lock);
  }
}
