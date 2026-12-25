const channel = process.env.NBBH_CHANNEL || "development";
if (!["development", "preview", "production"].includes(channel))
  throw Error("Unknown distribution");
if (
  channel !== "development" &&
  !/^https:\/\/[\w.-]+$/.test(process.env.EXPO_PUBLIC_API || "")
)
  throw Error("Specify a verified HTTPS API");
const id = "in.nbbh.counter" + (channel === "production" ? "" : "." + channel);
module.exports = {
  name: "NBBH Counter",
  slug: "nbbh-counter",
  version: "1.0.0",
  runtimeVersion: "1.0.0",
  updates: { enabled: false },
  android: { package: id, allowBackup: false, permissions: ["android.permission.USE_BIOMETRIC","android.permission.USE_FINGERPRINT"] },
  ios: { bundleIdentifier: id },
  plugins: [["expo-secure-store",{faceIDPermission:"Unlock your assigned offline billing allocation."}], ["expo-sqlite", { useSQLCipher: true }]],
};
