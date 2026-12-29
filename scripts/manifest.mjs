import { verifyMobileArchive } from "./check-mobile-archive.mjs";
import {
  verifyBuildReceipt,
  verifyLocalArtifacts,
} from "./local-artifacts.mjs";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { candidateDigests } from "./candidate-digests.mjs";
const releaseId = process.argv[2],
  dir = "release/" + releaseId + "/";
if (
  process.argv.length !== 8 ||
  !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,90}$/.test(releaseId)
)
  throw Error("Expected release ID, revision and four bundle receipts");
if (
  !fs.lstatSync("release").isDirectory() ||
  !fs.lstatSync("release/" + releaseId).isDirectory()
)
  throw Error("Expected a local release directory");
const expected = [
  "admin.tgz",
  "customer.tgz",
  "mobile.tgz",
  "server.tgz",
  "server.cdx.json",
  "mobile.cdx.json",
  "inputs.sha256",
];
const entries = fs.readdirSync(dir, { withFileTypes: true });
if (
  entries.length !== expected.length ||
  entries.some(
    (e) =>
      !expected.includes(e.name) ||
      !e.isFile() ||
      !fs.statSync(dir + e.name).size,
  )
)
  throw Error("Missing or unexpected local release artifacts");
verifyLocalArtifacts(dir);
verifyMobileArchive(dir + "mobile.tgz");
const hash = (file) =>
  createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const localFiles = Object.fromEntries(expected.map((f) => [f, hash(dir + f)]));
const revision = process.argv[3];
verifyBuildReceipt(
  revision,
  execFileSync("git", ["rev-parse", "--verify", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], {
    encoding: "utf8",
  }),
  process.argv.slice(4),
  localFiles,
);
const manifest = {
  releaseId,
  revision,
  timestamp: new Date().toISOString(),
  ...candidateDigests(),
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
fs.writeFileSync(dir + "manifest.json", JSON.stringify(manifest, null, 2), {
  flag: "wx",
  mode: 0o600,
});
