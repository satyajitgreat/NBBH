import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { migrationPlan } from "../database/migrations.mjs";

const hash = (data) => createHash("sha256").update(data).digest("hex");

// Packaging and release validation must use the same ordered SQL receipts.
export function candidateDigests() {
  const files = migrationPlan([]).map(({ name, hash }) => [name, hash]);
  return {
    contractDigest: hash(readFileSync("packages/contracts/openapi.yaml")),
    migrationDigest: hash(JSON.stringify(files)),
  };
}
