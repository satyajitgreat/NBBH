// Local Windows and Linux x64 CPU pilot. Run 'model' and 'web' in separate terminals.
import { createHash, randomBytes } from "node:crypto";
import {
  createReadStream,
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { availableParallelism } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const dir = join(root, ".local", "study-gen");
const keyFile = join(dir, "worker.key");
const modelName = process.env.NBBH_TUTOR_MODEL || "gemma-4-e2b";
if (!["qwen3.5-2b", "gemma-4-e2b"].includes(modelName))
  throw Error("Unsupported embedded teacher model");
const gemma = modelName === "gemma-4-e2b";
const filename = gemma ? "gemma-4-E2B_q4_0-it.gguf" : "Qwen3.5-2B-Q4_K_M.gguf";
const gguf = join(dir, filename);
const revision = gemma
  ? "675cff42a74c774d6cb76f76d8eacb49b48c9b93"
  : "f6d5376be1edb4d416d56da11e5397a961aca8ae";
const linux = process.platform === "linux";
if (process.arch !== "x64" || !(linux || process.platform === "win32"))
  throw Error("The pinned runner supports Linux x64 and Windows x64.");
const archive = linux
  ? "llama-b13749-bin-ubuntu-x64.tar.gz"
  : "llama-b13749-bin-win-cpu-x64.zip";
const folder = join(dir, "llama-b13749");
const bin = join(folder, linux ? "llama-server" : "llama-server.exe");
const threads = String(Math.min(4, availableParallelism()));
const weightsHash = gemma
  ? "fa401b55b07ee70a54c6dae3903c783a6e65064312529ea57175cb5f8dec6634"
  : "aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223";
const archiveHash = linux
  ? "12ad5b6497a949ec74912e0d381431de5b2c9b9f1d20e7ee78a7051f8267e0e8"
  : "c0fbeb7017030e5df92ad8eee321e19718735b04a2685da43e407ef13e2d0907";
const task = process.argv[2];

async function verify(file, expected) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  if (hash.digest("hex") !== expected)
    throw Error("Unexpected file checksum: " + file);
}
function run(file, args, config = {}) {
  return new Promise((ok, fail) => {
    const c = spawn(file, args, {
      windowsHide: true,
      cwd: root,
      stdio: "inherit",
      ...config,
    });
    c.once("error", fail);
    c.once("exit", (code) =>
      code === 0
        ? ok()
        : fail(Error("Local process exited with status " + code)),
    );
    const shutdown = () => c.kill();
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
    c.once("close", () => {
      process.off("SIGINT", shutdown);
      process.off("SIGTERM", shutdown);
    });
  });
}
async function get(url, path, digest) {
  if (!existsSync(path)) {
    await run(linux ? "curl" : "curl.exe", [
      "-q",
      "--location",
      "--fail",
      "--retry",
      "3",
      "--proto",
      "=https",
      "--continue-at",
      "-",
      "--output",
      path + ".part",
      url,
    ]);
    await verify(path + ".part", digest);
    const { renameSync } = await import("node:fs");
    renameSync(path + ".part", path);
  } else await verify(path, digest);
}
if (task === "install") {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  await get(
    "https://huggingface.co/" +
      (gemma
        ? "google/gemma-4-E2B-it-qat-q4_0-gguf"
        : "unsloth/Qwen3.5-2B-GGUF") +
      "/resolve/" +
      revision +
      "/" +
      filename,
    gguf,
    weightsHash,
  );
  await get(
    "https://github.com/ggml-org/llama.cpp/releases/download/b13749/" + archive,
    join(dir, archive),
    archiveHash,
  );
  if (!existsSync(bin)) {
    if (linux) {
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      await run("tar", [
        "-xzf",
        join(dir, archive),
        "--strip-components=1",
        "-C",
        folder,
      ]);
    } else
      await run("powershell.exe", [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "Expand-Archive -LiteralPath '.local/study-gen/" +
          archive +
          "' -DestinationPath '.local/study-gen/llama-b13749' -ErrorAction Stop",
      ]);
  }
  console.log("Verified model and llama.cpp for offline inference.");
} else if (task === "model") {
  await verify(gguf, weightsHash);
  if (!existsSync(bin)) throw Error("Run the install step first");
  // The file is inside the ignored local demo folder. No keys in URLs, argv or client bundles.
  if (!existsSync(keyFile))
    writeFileSync(keyFile, randomBytes(32).toString("hex"), {
      flag: "wx",
      mode: 0o600,
    });
  const key = readFileSync(keyFile, "utf8").trim();
  if (!/^[a-f0-9]{64}$/.test(key)) throw Error("Invalid local worker key");
  console.log("Starting private", modelName, "on 127.0.0.1:4166");
  await run(
    bin,
    [
      "-m",
      gguf,
      "--alias",
      modelName,
      "--host",
      "127.0.0.1",
      "--port",
      "4166",
      "--threads",
      linux ? threads : "1",
      "--threads-batch",
      linux ? threads : "2",
      "--poll",
      "0",
      "--poll-batch",
      "0",
      ...(linux ? [] : ["--prio", "1", "--prio-batch", "1", "--no-repack"]),
      "--threads-http",
      "2",
      "--ctx-size",
      "2048",
      "--parallel",
      "1",
      "--batch-size",
      "128",
      "--ubatch-size",
      "64",
      "--n-gpu-layers",
      "0",
      "--reasoning",
      "off",
      "--no-mmproj",
      "--offline",
      "--no-webui",
      "--no-slots",
      "--log-disable",
      "--no-cache-prompt",
      "--cache-ram",
      "0",
      "--no-context-shift",
    ],
    {
      env: {
        ...process.env,
        ...(linux ? { LD_LIBRARY_PATH: folder } : {}),
        LLAMA_API_KEY: key,
      },
    },
  );
} else if (task === "web") {
  const key = readFileSync(keyFile, "utf8").trim();
  if (!/^[a-f0-9]{64}$/.test(key)) throw Error("Invalid local worker key");
  const app = resolve(root, process.argv[3] || "apps/customer");
  const url = "http://127.0.0.1:4166/v1/models";
  const response = await fetch(url, {
    headers: { authorization: "Bearer " + key },
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (
    !response.ok ||
    !(await response.json()).data?.some((v) => v.id === modelName)
  )
    throw Error("Start the local teacher model and wait until it is ready.");
  await run(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      app,
      "-H",
      "127.0.0.1",
      "-p",
      "4167",
    ],
    {
      env: {
        ...process.env,
        NBBH_TUTOR_MODEL: modelName,
        NBBH_STUDY_KEY: key,
        NEXT_TELEMETRY_DISABLED: "1",
      },
    },
  );
} else throw Error("Choose install, model or web.");
