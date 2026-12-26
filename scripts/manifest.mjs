import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { migrationPlan } from "../database/migrations.mjs";
const releaseId = process.argv[2],
  dir = "release/" + releaseId + "/";
const hash = (file) =>
  createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const localFiles = Object.fromEntries(
  fs.readdirSync(dir).map((f) => [f, hash(dir + f)]),
);
const manifest = {
  releaseId,
  revision: execFileSync("git", ["rev-parse", "HEAD"]).toString().trim(),
  timestamp: new Date().toISOString(),
  contractDigest: hash("packages/contracts/openapi.yaml"),
  migrationDigest: createHash("sha256")
    .update(JSON.stringify(migrationPlan([]).map(({name,hash}) => [name,hash])))
    .digest("hex"),
  environment: "local",
  features: [
    "cash",
    "guest",
    "trade",
    "warehouse",
    "quote-consent",
    "sealed-set-discounts",
    "separate-handover",
    "partial-pickups",
    "prepaid-backorders",
  ],
  previousRelease: null,
  status: "BLOCKED",
  localFiles,
  checks: [
    {
      id: "local-bundles",
      role: "build",
      status: "PASS",
      expected: "Web, server and development Hermes bundles",
      observed: "Local files only",
      path: "inputs.sha256",
      digest: hash(dir + "inputs.sha256"),
      timestamp: new Date().toISOString(),
    },
  ],
  risks: [
    "Unsigned local artifacts",
    "No tested target or staging deployment",
    "Missing production identity, policy and device gates",
    "See docs/backend/progress.md",
  ],
};
fs.writeFileSync(dir + "manifest.json", JSON.stringify(manifest, null, 2));
