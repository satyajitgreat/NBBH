const channel = process.env.NBBH_CHANNEL || "development";
if (!["development", "preview", "production"].includes(channel))
  throw Error("Unknown distribution");
if (
  channel !== "development" &&
  process.env.EXPO_PUBLIC_API !==
    (channel === "production" ? "https://staff.nbbh.shop" : "https://staff.staging.nbbh.shop")
)
  throw Error("Select the nbbh.shop staff API for this build channel.");
if (process.env.EXPO_NO_CLIENT_ENV_VARS)
  throw Error("Enable API address injection for the counter.");
if (channel === "development" && process.env.EXPO_PUBLIC_API) {
  const api = process.env.EXPO_PUBLIC_API;
  const origin = new URL(api);
  if (
    api !== origin.origin ||
    (origin.protocol !== "https:" && api !== "http://10.0.2.2:4100") ||
    origin.hostname.endsWith(".") ||
    ["staff.nbbh.shop", "nbbh.shop"].includes(origin.hostname)
  ) throw Error("Use an HTTPS test origin or the Android emulator for development.");
}
const id = "in.nbbh.counter" + (channel === "production" ? "" : "." + channel);
module.exports = {
  name: "NBBH Counter",
  slug: "nbbh-counter",
  version: "1.0.0",
  runtimeVersion: "1.0.0",
  updates: { enabled: false },
  android: { package: id, allowBackup: false, permissions: ["android.permission.USE_BIOMETRIC","android.permission.USE_FINGERPRINT"] },
  ios: { bundleIdentifier: id },
  plugins: [["expo-camera",{recordAudioAndroid:false,barcodeScannerEnabled:true}], ["expo-secure-store",{faceIDPermission:"Unlock your assigned offline billing allocation."}], ["expo-sqlite", { useSQLCipher: true }]],
};
