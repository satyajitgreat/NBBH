import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { readEvidence, reviewJson } from "./review-json.mjs";

const packageName = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/i;

// npm ci can try to resolve a missing transitive entry before checking that
// the lock is in sync. Check every declared edge first, without a registry.
// npm remains responsible for semver and platform compatibility.
export function verifyTree(packages, onEdge) {
  const parent = (path) =>
    path.slice(0, Math.max(0, path.lastIndexOf("/node_modules/")));
  const pending = [["", true]];
  const reached = new Map();
  while (pending.length) {
    const [path, runtime] = pending.pop();
    if (reached.has(path) && (reached.get(path) || !runtime)) continue;
    reached.set(path, runtime);
    const entry = packages[path];
    const regular = entry.dependencies ?? {};
    const optional = entry.optionalDependencies ?? {};
    const peers = entry.peerDependencies ?? {};
    const dev = path ? {} : (entry.devDependencies ?? {});
    const names = new Set([
      ...Object.keys(regular),
      ...Object.keys(optional),
      ...Object.keys(peers),
      ...Object.keys(dev),
    ]);
    for (const name of names) {
      assert.match(name, packageName);
      const peerOnly =
        Object.hasOwn(peers, name) &&
        !Object.hasOwn(regular, name) &&
        !Object.hasOwn(dev, name) &&
        !Object.hasOwn(optional, name);
      const optionalPeer =
        peerOnly && entry.peerDependenciesMeta?.[name]?.optional === true;
      let base = peerOnly ? parent(path) : path;
      let key;
      for (;;) {
        key = (base ? base + "/" : "") + "node_modules/" + name;
        if (Object.hasOwn(packages, key) || !base) break;
        base = parent(base);
      }
      if (!Object.hasOwn(packages, key)) {
        assert.ok(optionalPeer, "Missing dependency: " + path + " -> " + name);
        continue;
      }
      // Keep platform-specific binaries pinned even on hosts that skip installation.
      const spec = optional[name] ?? regular[name] ?? dev[name];
      if (/^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/i.test(spec)) {
        assert.equal(
          packages[key].version,
          spec,
          "Incorrect dependency pin: " + key,
        );
      }
      const required =
        runtime &&
        !optionalPeer &&
        !Object.hasOwn(optional, name) &&
        (!Object.hasOwn(dev, name) || Object.hasOwn(regular, name));
      if (required) {
        const target = packages[key];
        assert.ok(
          !target.dev && !target.optional && !target.devOptional,
          "Required runtime dependency marked for omission: " + key,
        );
      }
      onEdge?.(path, key, optionalPeer || Object.hasOwn(optional, name));
      pending.push([key, required]);
    }
  }
  for (const key of Object.keys(packages))
    assert.ok(reached.has(key), "Unreachable package: " + key);
}

// Run before npm ci, including on build hosts with an empty cache. npm verifies
// the archive against these pins during installation.
export function verifyLock(manifest, lock) {
  assert.equal(lock.lockfileVersion, 3);
  assert.equal(lock.name, manifest.name);
  assert.equal(
    lock.version,
    manifest.version,
    "Lock disagrees with manifest: version",
  );
  const root = lock.packages[""];
  assert.equal(
    root.hasInstallScript ?? false,
    ["preinstall", "install", "postinstall"].some(
      (name) => !!manifest.scripts?.[name],
    ),
    "Lock disagrees with manifest: install scripts",
  );
  for (const key of [
    "name",
    "version",
    "dependencies",
    "devDependencies",
    "optionalDependencies",
    "peerDependencies",
  ]) {
    assert.deepEqual(
      root[key],
      manifest[key],
      "Lock disagrees with manifest: " + key,
    );
  }
  // These manifests use exact versions and Expo's patch-level ranges.
  // Keep this pre-install check independent of node_modules.
  for (const [name, spec] of Object.entries({
    ...root.dependencies,
    ...root.devDependencies,
    ...root.optionalDependencies,
  })) {
    assert.ok(
      Object.hasOwn(lock.packages, "node_modules/" + name),
      "Missing direct dependency: " + name,
    );
    const actual = lock.packages["node_modules/" + name].version;
    if (spec.startsWith("~")) {
      const range = /^~(\d+\.\d+)\.(\d+)$/.exec(spec);
      const installed = /^(\d+\.\d+)\.(\d+)$/.exec(actual);
      assert.ok(
        range &&
          installed &&
          installed[1] === range[1] &&
          BigInt(installed[2]) >= BigInt(range[2]),
        "Outside patch range: " + name,
      );
    } else {
      assert.equal(actual, spec, "Incorrect direct pin: " + name);
    }
  }
  // The project uses exact global pins and direct dependency overrides
  // under a package name. A hoisted copy elsewhere is not evidence that
  // every installation of the parent actually resolves its intended pin.
  const scoped = new Map();
  for (const [parent, overrides] of Object.entries(manifest.overrides ?? {})) {
    if (typeof overrides === "string") continue;
    assert.match(parent, packageName);
    for (const [name, version] of Object.entries(overrides)) {
      assert.match(name, packageName);
      assert.equal(typeof version, "string");
    }
    scoped.set(parent, overrides);
  }
  const consumers = new Map();
  const integrityBySource = new Map();
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (!path) continue;
    const parts = path.split("node_modules/");
    assert.equal(parts.shift(), "", "Invalid dependency path");
    const folder = parts.pop();
    assert.ok(
      packageName.test(folder) &&
        parts.every((p) => p.endsWith("/") && packageName.test(p.slice(0, -1))),
      "Invalid dependency path: " + path,
    );
    const name = entry.name ?? folder;
    if (scoped.has(folder))
      consumers.set(path, new Map(Object.entries(scoped.get(folder))));
    assert.ok(
      !entry.link && !entry.inBundle && packageName.test(name),
      "Unsupported dependency: " + path,
    );
    assert.match(
      entry.version,
      /^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?(?:\+[a-z0-9.-]+)?$/i,
    );
    if (name !== folder) {
      // Metro's hoisted Babel alias is the only rename in these two trees.
      const alias = "@babel/traverse--for-generate-function-map";
      const source = lock.packages["node_modules/metro-source-map"];
      assert.ok(
        path === "node_modules/" + alias &&
          name === "@babel/traverse" &&
          source?.dependencies?.[alias] === "npm:@babel/traverse@^7.25.3",
        "Unexpected dependency alias: " + path,
      );
    }
    const override = manifest.overrides?.[folder];
    if (typeof override === "string")
      assert.equal(entry.version, override, "Incorrect override: " + folder);
    const file = name.split("/").at(-1) + "-" + entry.version + ".tgz";
    assert.equal(
      entry.resolved,
      "https://registry.npmjs.org/" + name + "/-/" + file,
      "Unexpected package source: " + path,
    );
    assert.match(
      entry.integrity,
      /^sha512-[a-zA-Z0-9+/]{86}==$/,
      "Missing SHA-512 pin: " + path,
    );
    const value = entry.integrity.slice(7);
    assert.equal(
      Buffer.from(value, "base64").toString("base64"),
      value,
      "Invalid SHA-512 encoding: " + path,
    );
    if (integrityBySource.has(entry.resolved))
      assert.equal(
        integrityBySource.get(entry.resolved),
        entry.integrity,
        "Conflicting package integrity: " + path,
      );
    integrityBySource.set(entry.resolved, entry.integrity);
  }
  verifyTree(lock.packages, (path, key) => {
    const pins = consumers.get(path);
    if (!pins) return;
    const child = key.split("node_modules/").at(-1);
    if (!pins.has(child)) return;
    assert.equal(
      lock.packages[key].version,
      pins.get(child),
      "Incorrect override: " + path + "/" + child,
    );
    pins.delete(child);
  });
  for (const [path, pins] of consumers)
    assert.equal(pins.size, 0, "Missing override dependency: " + path);
  for (const parent of scoped.keys())
    assert.ok(
      [...consumers.keys()].some(
        (path) => path.split("node_modules/").at(-1) === parent,
      ),
      "Missing override parent: " + parent,
    );
  return Object.keys(lock.packages).length - 1;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const dir of process.argv.length > 2
    ? process.argv.slice(2)
    : [".", "apps/mobile"]) {
    const read = (name) => reviewJson(readEvidence(join(dir, name)));
    console.log(
      "Checked dependency pins",
      dir,
      verifyLock(read("package.json"), read("package-lock.json")),
    );
  }
}
