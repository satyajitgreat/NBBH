// Metro 0.83.3 sends a filename to image-size for normal assets and bytes
// for zipped assets. The pinned image-size 2 accepts only bytes. Retire this
// compatibility step when the upstream Metro reader handles both inputs.
import { createHash } from "node:crypto";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = realpathSync(dirname(fileURLToPath(import.meta.url)));
const file = join(dir, "node_modules", "metro", "src", "Assets.js");
if (realpathSync(file) !== file) throw Error("Expected local Metro installation");
const original = "bb3f83881e8f3d765c8b9c1bf1de0e4f6ae5143e7eebf6f58a1df52fa6e793ec";
const updated = "4c6b7be284e52b2d69e9c394a81abdb8fbe15b65364b6c45c2da91d79ac9a1f7";
const digest = source => createHash("sha256").update(source).digest("hex");
const source = readFileSync(file, "utf8");
if (digest(source) !== updated) {
  if (digest(source) !== original) throw Error("Review Metro asset reader before changing versions");
  const revised = source.replace(
    "(0, _imageSize.default)(isImageInput)",
    '(0, _imageSize.default)(typeof isImageInput === "string" ? _fs.default.readFileSync(isImageInput) : isImageInput)',
  );
  if (digest(revised) !== updated) throw Error("Unexpected Metro asset reader change");
  writeFileSync(file, revised);
}
