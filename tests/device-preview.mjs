import { test } from "node:test";
import assert from "node:assert/strict";
import { restart } from "../scripts/device-preview.mjs";
test("restart only an assigned preview, refuse emulator, unsafe APK and dead process", async () => {
  for (const serial of [undefined, null, "", "-d", "localhost:5555"]) {
    let executed = false;
    await assert.rejects(restart(serial, () => { executed = true; }, async () => {}), /USB device/);
    assert.equal(executed, false);
  }
  for (const mode of [
    "ok",
    "emulator",
    "backup",
    "debug",
    "crash",
    "bad-launch",
    "running",
  ]) {
    let stopped = false,
      started = false;
    const run = (args) => {
      assert.deepEqual(args.slice(0, 2), ["-s", "test"]);
      const [, , cmd, action, prop] = args;
      if (cmd === "get-state") return "device";
      if (action === "getprop")
        return prop.endsWith("sdk") ? "34" : mode === "emulator" ? "1" : "0";
      if (action === "dumpsys")
        return (
          "Package [in.nbbh.counter.preview] versionName=1.0 android.permission.USE_BIOMETRIC " +
          (mode === "debug"
            ? "DEBUGGABLE"
            : mode === "backup"
              ? "ALLOW_BACKUP"
              : "")
        );
      if (action === "pidof")
        return !stopped || mode === "running"
          ? "110"
          : started && mode !== "crash"
            ? "111"
            : "";
      assert.equal(args.at(-1), "in.nbbh.counter.preview");
      if (prop === "force-stop") {
        stopped = true;
        return "";
      }
      if (prop === "start") {
        started = true;
        return mode === "bad-launch" ? "Status: ok-ish" : "Status: ok";
      }
      throw Error("Unexpected command");
    };
    const task = restart("test", run, async () => {});
    if (mode === "ok")
      assert.equal((await task).status, "MANUAL_CHECKS_REQUIRED");
    else await assert.rejects(task);
    if (["emulator", "backup", "debug"].includes(mode))
      assert.equal(stopped, false);
  }
});
