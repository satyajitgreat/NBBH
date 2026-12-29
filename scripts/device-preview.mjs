import { execFileSync } from "node:child_process";
import { openSync, closeSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const pkg = "in.nbbh.counter.preview";
export async function restart(serial, execute, wait) {
  if (typeof serial !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(serial))
    throw Error("Specify one USB device");
  const run = (...args) => execute(["-s", serial, ...args]).trim();
  const shell = (...args) => run("shell", ...args);
  if (
    run("get-state") !== "device" ||
    shell("getprop", "ro.kernel.qemu") === "1" ||
    shell("getprop", "ro.boot.qemu") === "1"
  )
    throw Error("Physical preview device required");
  const sdk = Number(shell("getprop", "ro.build.version.sdk"));
  const info = shell("dumpsys", "package", pkg);
  const version = info.match(/versionName=([^\s]+)/)?.[1];
  if (
    !Number.isInteger(sdk) ||
    sdk < 23 ||
    !version ||
    !info.includes("Package [" + pkg + "]") ||
    !info.includes("android.permission.USE_BIOMETRIC") ||
    /\b(ALLOW_BACKUP|DEBUGGABLE)\b/.test(info)
  )
    throw Error("Check installed preview permissions and build");
  const pid = () => shell("pidof", pkg);
  if (!/^\d+$/.test(pid())) throw Error("Open the assigned preview first");
  shell("am", "force-stop", pkg);
  if (pid()) throw Error("Preview did not stop");
  const result = shell(
    "am",
    "start",
    "-W",
    "-a",
    "android.intent.action.MAIN",
    "-c",
    "android.intent.category.LAUNCHER",
    "-p",
    pkg,
  );
  if (!/^Status: ok\s*$/m.test(result)) throw Error("Preview launch failed");
  await wait(3000);
  if (!/^\d+$/.test(pid())) throw Error("Process exited");
  return {
    pkg,
    version,
    sdk,
    at: new Date().toISOString(),
    processRestarted: true,
    status: "MANUAL_CHECKS_REQUIRED",
    checks: [
      "cancel biometric and verify locked",
      "unlock with enrolled biometric",
      "compare pending IDs and quantities",
      "resync twice and reconcile one receipt",
      "scan seal twice",
      "print and rescan receipt",
    ],
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [serial, output, flag] = process.argv.slice(2);
  if (process.argv.length !== 5 || !output || flag !== "--restart-preview")
    throw Error("Expected USB serial, new evidence path and --restart-preview");
  const execute = (args) => {
    try {
      return execFileSync("adb", args, {
        windowsHide: true,
        timeout: 30000,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (e) {
      if (args[3] === "pidof" && e.status === 1 && !e.stderr && !e.stdout)
        return "";
      throw Error("Check Android platform tools and USB authorization");
    }
  };
  // Reserve evidence storage before touching the assigned preview. An
  // interruption leaves an empty file, never a claim of a successful restart.
  const fd = openSync(output, "wx", 0o600);
  try {
    const evidence = await restart(
      serial,
      execute,
      (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    );
    writeFileSync(fd, JSON.stringify(evidence, null, 2) + "\n");
  } finally {
    closeSync(fd);
  }
}
