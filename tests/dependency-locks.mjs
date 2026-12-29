import { createHash } from "node:crypto";
import {
  verifyBuildReceipt,
  verifyInputs,
  verifyInventory,
} from "../scripts/local-artifacts.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { imageReceipts, checkImage } from "../scripts/image-receipts.mjs";
import { verifyLock, verifyTree } from "../scripts/check-locks.mjs";

test("required packages stay reachable and present in production installs", () => {
  const manifest = JSON.parse(readFileSync("package.json", "utf8"));
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
  const protocol = "node_modules/pg-protocol";
  const missing = structuredClone(lock);
  delete missing.packages[protocol];
  assert.throws(
    () => verifyLock(manifest, missing),
    /Missing dependency: .*pg-protocol/,
  );
  for (const flag of ["dev", "optional", "devOptional"]) {
    const pruned = structuredClone(lock);
    pruned.packages[protocol][flag] = true;
    assert.throws(
      () => verifyLock(manifest, pruned),
      /Required runtime dependency/,
    );
  }
  const extra = structuredClone(lock);
  extra.packages["node_modules/zod/" + protocol] = lock.packages[protocol];
  assert.throws(() => verifyLock(manifest, extra), /Unreachable package/);
});

test("scoped overrides follow each consumer and the same source has one integrity pin", () => {
  const manifest = JSON.parse(readFileSync("package.json", "utf8"));
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
  const p = lock.packages;
  const parent = "node_modules/zod/node_modules/exceljs";
  const child = parent + "/node_modules/uuid";
  p["node_modules/zod"].dependencies = { exceljs: "*" };
  p[parent] = structuredClone(p["node_modules/exceljs"]);
  p[child] = structuredClone(p["node_modules/uuid"]);
  verifyLock(manifest, lock);
  const original = p[child];
  p[child] = {
    ...original,
    integrity: "sha512-" + Buffer.alloc(64, 1).toString("base64"),
  };
  assert.throws(
    () => verifyLock(manifest, lock),
    /Conflicting package integrity/,
  );
  p[child] = {
    ...original,
    version: "1.0.0",
    resolved: original.resolved.replace(original.version, "1.0.0"),
  };
  assert.throws(() => verifyLock(manifest, lock), /Incorrect override/);
  delete p[child];
  delete p[parent].dependencies.uuid;
  assert.throws(
    () => verifyLock(manifest, lock),
    /Missing override dependency/,
  );
});

test("native build packages stay locked even when optional on another platform", () => {
  const manifest = JSON.parse(readFileSync("package.json", "utf8"));
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
  const key = "node_modules/@esbuild/linux-x64";
  const binary = lock.packages[key];
  delete lock.packages[key];
  assert.throws(
    () => verifyLock(manifest, lock),
    /Missing dependency: .*@esbuild/,
  );
  lock.packages[key] = {
    ...binary,
    version: "0.0.1",
    resolved: binary.resolved.replace(binary.version, "0.0.1"),
  };
  assert.throws(() => verifyLock(manifest, lock), /Incorrect dependency pin/);
});

test("peers resolve beside the consumer and optional peers may be absent", () => {
  const manifest = JSON.parse(readFileSync("package.json", "utf8"));
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
  const consumer = lock.packages["node_modules/zod"];
  consumer.peerDependencies = { "pg-protocol": "*", "not-installed": "*" };
  consumer.peerDependenciesMeta = { "not-installed": { optional: true } };
  verifyLock(manifest, lock);
  const nested = "node_modules/zod/node_modules/pg-protocol";
  lock.packages[nested] = lock.packages["node_modules/pg-protocol"];
  assert.throws(() => verifyLock(manifest, lock), /Unreachable package/);
  delete lock.packages[nested];
  consumer.peerDependenciesMeta = {};
  assert.throws(
    () => verifyLock(manifest, lock),
    /Missing dependency: .*not-installed/,
  );
});

for (const dir of [".", "apps/mobile"]) {
  test(
    "dependency sources and integrity are pinned before install in " + dir,
    () => {
      const read = (name) => JSON.parse(readFileSync(dir + "/" + name, "utf8"));
      const manifest = read("package.json"),
        lock = read("package-lock.json");
      assert.ok(verifyLock(manifest, lock) > 0);
      const key = "node_modules/" + (dir === "." ? "pg-protocol" : "expo");
      for (const patch of [
        { integrity: undefined },
        { integrity: "sha512-" + "/".repeat(86) + "==" },
        { resolved: "file:archive.tgz" },
        { resolved: undefined },
        { link: true },
        { version: "1.0.0/unexpected" },
      ]) {
        const bad = structuredClone(lock);
        Object.assign(bad.packages[key], patch);
        assert.throws(() => verifyLock(manifest, bad));
      }
      const lifecycle = structuredClone(lock);
      lifecycle.packages[""].hasInstallScript =
        !lifecycle.packages[""].hasInstallScript;
      assert.throws(() => verifyLock(manifest, lifecycle), /install scripts/);
      const changed = structuredClone(lock);
      const direct = "node_modules/" + (dir === "." ? "express" : "expo");
      changed.packages[direct] = {
        ...lock.packages[key],
        name: key.slice(13),
        version: "0.0.1",
      };
      assert.throws(
        () => verifyLock(manifest, changed),
        /Incorrect direct pin/,
      );
      const renamed = structuredClone(lock);
      renamed.packages["node_modules/extra"] = {
        ...lock.packages[key],
        name: key.slice(13),
      };
      assert.throws(
        () => verifyLock(manifest, renamed),
        /Unexpected dependency alias/,
      );
      const overridden = structuredClone(lock);
      const overriddenEntry =
        overridden.packages[
          dir === "." ? "node_modules/uuid" : "node_modules/glob"
        ];
      overriddenEntry.resolved = overriddenEntry.resolved.replace(
        overriddenEntry.version,
        "1.0.0",
      );
      overriddenEntry.version = "1.0.0";
      assert.throws(
        () => verifyLock(manifest, overridden),
        /Incorrect override/,
      );
      if (dir !== ".") {
        for (const version of ["15.0.7", "15.1.0", "15.0.9-beta.1"]) {
          const mobile = structuredClone(lock);
          mobile.packages["node_modules/expo-crypto"].version = version;
          assert.throws(
            () => verifyLock(manifest, mobile),
            /Outside patch range/,
          );
        }
        const mobile = structuredClone(lock);
        const alias = "@babel/traverse--for-generate-function-map";
        delete mobile.packages["node_modules/metro-source-map"].dependencies[
          alias
        ];
        assert.throws(
          () => verifyLock(manifest, mobile),
          /Unexpected dependency alias/,
        );
      }
      const bad = structuredClone(lock);
      delete bad.packages[
        "node_modules/" + Object.keys(manifest.dependencies)[0]
      ];
      assert.throws(
        () => verifyLock(manifest, bad),
        /Missing direct dependency/,
      );
      assert.throws(
        () => verifyLock({ ...manifest, version: "0.0.0" }, lock),
        /Lock disagrees/,
      );
    },
  );
}

test("image publication checks all six build identities before signing a registry digest", () => {
  const release = "review-938",
    revision = "a".repeat(40);
  const services = ["api", "worker", "migrate", "report", "admin", "customer"];
  const rows = services.map(
    (name, i) => name + " sha256:" + String(i + 1).repeat(64),
  );
  const content = (lines) =>
    Buffer.from([release + " " + revision, ...lines, ""].join("\n"));
  const read = (lines, expected) =>
    imageReceipts(content(lines), release, revision, expected);
  const { ids, hash } = read(rows);
  assert.equal(read(rows, hash).hash, hash);
  assert.throws(() => imageReceipts(content(rows), "other", revision));
  assert.throws(() => imageReceipts(content(rows), release, "b".repeat(40)));
  assert.throws(
    () => read([...rows].reverse(), hash),
    /Build receipts changed/,
  );
  assert.throws(() => read(rows.slice(1)));
  for (const first of [
    rows[1],
    rows[1].replace("worker", "api"),
    "other sha256:" + "0".repeat(64),
    "api bad",
    rows[0] + " extra",
  ])
    assert.throws(() => read([first, ...rows.slice(1)]));
  for (const name of services) {
    const id = ids.get(name);
    for (const ref of [
      "nbbh-" + name + ":" + release,
      "registry/" + name + ":" + release,
      "registry/" + name + "@sha256:" + "e".repeat(64),
    ]) {
      assert.equal(
        checkImage(ids, name, ref, (requested) => {
          assert.equal(requested, ref);
          return id;
        }),
        id,
      );
      assert.throws(
        () => checkImage(ids, name, ref, () => "sha256:" + "0".repeat(64)),
        /Wrong image/,
      );
    }
  }
  assert.throws(() => checkImage(ids, "other", "unlisted", () => undefined));
  assert.throws(() => checkImage(ids, "api", "--help", () => ids.get("api")));
});

test("the four packaged files must match one clean build revision", () => {
  const revision = "a".repeat(40);
  const files = Object.fromEntries(
    ["admin", "customer", "mobile", "server"].map((name) => [
      name + ".tgz",
      createHash("sha256").update(name).digest("hex"),
    ]),
  );
  const recorded = Object.values(files);
  const check = (
    changed = files,
    hashes = recorded,
    current = revision,
    changes = "",
  ) => verifyBuildReceipt(revision, current, changes, hashes, changed);
  check();
  assert.throws(
    () => check(files, recorded, "b".repeat(40)),
    /Source revision/,
  );
  assert.throws(
    () => check(files, recorded, revision, " M Dockerfile"),
    /Source tree/,
  );
  assert.throws(() => check(files, recorded.slice(1)), /Missing bundle/);
  assert.throws(() => check(files, [...recorded].reverse()), /Bundle changed/);
  for (const name of Object.keys(files))
    assert.throws(
      () => check({ ...files, [name]: "0".repeat(64) }),
      /Bundle changed/,
    );
});

test("release inputs require every current checksum in build order", () => {
  const rows = ["root", "mobile"].map(
    (name) =>
      createHash("sha256").update(name).digest("hex") + "  " + name + "\n",
  );
  const check = (text) =>
    verifyInputs(text, ["root", "mobile"], (name) => Buffer.from(name));
  check(rows.join(""));
  for (const bad of [
    rows[0],
    rows[0] + rows[0],
    rows[1] + rows[0],
    rows.join("").replace(/^./, "x"),
  ])
    assert.throws(() => check(bad), /Release inputs/);
});

function component(name, entry) {
  const { version, integrity, resolved } = entry;
  return {
    name,
    version,
    type: "library",
    scope: entry.optional || entry.devOptional ? "optional" : "required",
    "bom-ref": name + "@" + version,
    purl: "pkg:npm/" + name.replace("@", "%40") + "@" + version,
    ...(integrity
      ? {
          hashes: [
            {
              alg: "SHA-512",
              content: Buffer.from(integrity.slice(7), "base64").toString(
                "hex",
              ),
            },
          ],
        }
      : {}),
    externalReferences: resolved
      ? [{ type: "distribution", url: resolved }]
      : [],
  };
}

test("local release requires the right component inventory and direct dependencies", () => {
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
  const root = lock.name + "@" + lock.version;
  const components = [];
  const bom = {
    bomFormat: "CycloneDX",
    metadata: { component: component(lock.name, lock) },
    components,
  };
  const included = new Set();
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (!path || entry.optional || entry.devOptional) continue;
    const name = entry.name ?? path.split("node_modules/").at(-1);
    const id = name + "@" + entry.version;
    if (!included.has(id)) {
      components.push(component(name, entry));
      included.add(id);
    }
  }
  const ids = new Map([["", root]]);
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (path)
      ids.set(
        path,
        (entry.name ?? path.split("node_modules/").at(-1)) +
          "@" +
          entry.version,
      );
  }
  const links = new Map([root, ...included].map((id) => [id, new Set()]));
  verifyTree(lock.packages, (path, key) => {
    if (included.has(ids.get(key))) links.get(ids.get(path))?.add(ids.get(key));
  });
  bom.dependencies = Array.from(links, ([ref, children]) => ({
    ref,
    dependsOn: [...children],
  }));
  verifyInventory(bom, lock);
  for (const change of [
    (x) => (x.metadata.component["bom-ref"] = "other"),
    (x) => (x.metadata.component.purl = "pkg:npm/other@1.0.0"),
    (x) => (x.components[0].purl = "pkg:npm/other@1.0.0"),
    (x) => (x.components[0].scope = "optional"),
    (x) => (x.components[0].type = "application"),
    (x) => (x.components[0].hashes = []),
    (x) => (x.components[0].hashes[0].alg = "other"),
    (x) => x.components[0].hashes.push(x.components[0].hashes[0]),
    (x) => (x.components[0].externalReferences[0].url = "file:wrong"),
    (x) => (x.components[0].externalReferences = []),
    (x) => x.components.pop(),
    (x) => x.components.push(x.components[0]),
    (x) => (x.components[0].hashes[0].content = "bad"),
    (x) => x.dependencies[0].dependsOn.pop(),
    (x) =>
      x.components.push({ name: "extra", version: "0", "bom-ref": "extra@0" }),
  ]) {
    const altered = structuredClone(bom);
    change(altered);
    assert.throws(() => verifyInventory(altered, lock));
  }
});

test("CycloneDX dependencies preserve indirect links, including installed optional branches", () => {
  const parent = "adapter@1.0.0",
    child = "codec@1.0.0",
    root = "app@1.0.0";
  const lock = {
    name: "app",
    version: "1.0.0",
    packages: {
      "": { optionalDependencies: { adapter: "1.0.0" } },
      "node_modules/adapter": {
        version: "1.0.0",
        optional: true,
        dependencies: { codec: "1.0.0" },
      },
      "node_modules/adapter/node_modules/codec": {
        version: "1.0.0",
        optional: true,
      },
    },
  };
  const bom = {
    bomFormat: "CycloneDX",
    metadata: { component: component("app", lock) },
    components: ["adapter", "codec"].map((name) =>
      component(name, { version: "1.0.0", optional: true }),
    ),
    dependencies: [
      { ref: root, dependsOn: [parent] },
      { ref: parent, dependsOn: [child] },
      { ref: child, dependsOn: [] },
    ],
  };
  verifyInventory(bom, lock);
  verifyInventory(
    { ...bom, components: [], dependencies: [{ ref: root, dependsOn: [] }] },
    lock,
  );
  for (const mutate of [
    (b) => b.dependencies.pop(),
    (b) => b.dependencies.push(b.dependencies[1]),
    (b) => b.dependencies[1].dependsOn.pop(),
    (b) => b.dependencies[1].dependsOn.push(child),
    (b) => b.dependencies[1].dependsOn.push("unlisted"),
    (b) => b.dependencies[0].dependsOn.push(child),
    (b) => {
      b.components.pop();
      b.dependencies.pop();
      b.dependencies[1].dependsOn = [];
    },
    (b) => {
      b.components.shift();
      b.dependencies.splice(1, 1);
      b.dependencies[0].dependsOn = [];
    },
  ]) {
    const copy = structuredClone(bom);
    mutate(copy);
    assert.throws(() => verifyInventory(copy, lock));
  }
});
