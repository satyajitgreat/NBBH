import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const services = ["api", "worker", "migrate", "report", "admin", "customer"];
const digest = /^sha256:[a-f0-9]{64}$/;

// The first line identifies the build. Each service has exactly one image ID.
// The workflow keeps the file hash separately between build and publication.
export function imageReceipts(bytes, release, revision, expectedHash) {
  assert.match(release, /^[A-Za-z0-9][A-Za-z0-9_.-]{0,90}$/);
  assert.match(revision, /^[0-9a-f]{40}$/);
  const hash = createHash("sha256").update(bytes).digest("hex");
  if (expectedHash !== undefined)
    assert.equal(hash, expectedHash, "Build receipts changed");
  const rows = new TextDecoder("utf-8", { fatal: true })
    .decode(bytes)
    .split("\n");
  assert.equal(
    rows.shift(),
    release + " " + revision,
    "Wrong release or revision",
  );
  assert.equal(rows.pop(), "");
  assert.equal(rows.length, services.length);
  const ids = new Map();
  for (const row of rows) {
    const [service, id, ...extra] = row.split(" ");
    assert.ok(services.includes(service) && !ids.has(service) && !extra.length);
    assert.match(id, digest);
    ids.set(service, id);
  }
  assert.equal(
    new Set(ids.values()).size,
    services.length,
    "Repeated image ID",
  );
  return { ids, hash };
}

function inspect(ref) {
  return execFileSync(
    "docker",
    ["image", "inspect", "--format", "{{.Id}}", ref],
    {
      encoding: "utf8",
      timeout: 30000,
    },
  ).trim();
}

export function checkImage(ids, service, ref, lookup = inspect) {
  const id = ids.get(service);
  assert.ok(id && ref && !ref.startsWith("-"));
  assert.equal(lookup(ref), id, "Wrong image for " + service);
  return id;
}

if (import.meta.main) {
  const [release, revision, expected, service, ref] = process.argv.slice(2);
  assert.ok(process.argv.length === 4 || process.argv.length === 7);
  assert.match(release, /^[A-Za-z0-9][A-Za-z0-9_.-]{0,90}$/);
  const { ids, hash } = imageReceipts(
    readFileSync("release/" + release + "/images.txt"),
    release,
    revision,
    expected,
  );
  if (expected === undefined) {
    for (const name of services)
      checkImage(ids, name, "nbbh-" + name + ":" + release);
    console.log(hash);
  } else {
    console.log(checkImage(ids, service, ref));
  }
}
