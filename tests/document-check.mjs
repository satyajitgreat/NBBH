import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, writeFile, rename, link, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compareDocuments } from "../scripts/document-check.mjs";
test("document snapshot counts repeated links, detects changed bytes and refuses linked or empty evidence", async () => {
  const dir = await mkdtemp(join(tmpdir(), "nbbh-doc-"));
  try {
    const digest = createHash("sha256").update("original").digest("hex");
    const rows = ["IDENTITY", "AGREEMENT"].map((kind, i) => ({
      kind,
      id: String(i),
      fingerprint: digest,
    }));
    const path = join(dir, "private.file");
    assert.equal((await compareDocuments(dir, rows)).missing, 1);
    await writeFile(path, "original");
    const ok = await compareDocuments(dir, rows);
    assert.equal(ok.ok, true);
    assert.equal(ok.links, 2);
    assert.equal((await compareDocuments(dir, rows, ok.manifest)).ok, true);
    assert.equal((await compareDocuments(dir, rows, "invalid")).ok, false);
    assert.equal(ok.required, 1);
    assert.ok(!JSON.stringify(ok).includes("private.file"));
    const copy = join(dir, "another.file");
    await rename(path, copy);
    assert.deepEqual(await compareDocuments(dir, rows.reverse()), ok);
    assert.equal((await compareDocuments(dir, [])).ok, false);
    assert.equal(
      (
        await compareDocuments(dir, [
          ...rows,
          { kind: "AGREEMENT", id: "3", fingerprint: null },
        ])
      ).ok,
      false,
    );
    await writeFile(copy, "modified");
    const changed = await compareDocuments(dir, rows);
    assert.equal(changed.ok, false);
    assert.notEqual(changed.manifest, ok.manifest);
    await writeFile(copy, "");
    await assert.rejects(compareDocuments(dir, rows));
    await writeFile(copy, "original");
    await link(copy, path);
    await assert.rejects(compareDocuments(dir, rows));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("source scan rejects names the recovery extractor cannot restore", {
  skip: process.platform === "win32",
}, async () => {
  const dir = await mkdtemp(join(tmpdir(), "nbbh-doc-name-"));
  try {
    await writeFile(join(dir, "terms\\agreement"), "original");
    await assert.rejects(compareDocuments(dir, []), /Unsupported archive name/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
