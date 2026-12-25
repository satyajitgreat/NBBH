import { registerRootComponent } from "expo";
import * as Crypto from "expo-crypto";
import App from "./App";
if (!globalThis.crypto) globalThis.crypto = Crypto;
else if (!globalThis.crypto.randomUUID)
  globalThis.crypto.randomUUID = Crypto.randomUUID;
registerRootComponent(App);
