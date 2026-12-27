import React, { useRef, useState } from "react";
import { CameraView, useCameraPermissions } from "expo-camera";
import { Button, Modal, Text, View } from "react-native";
import { scanCode, signAddress } from "../../packages/mobile-tools";
export function Scan({
  label,
  merchant = false,
  onCode,
}: {
  label: string;
  merchant?: boolean;
  onCode: (code: string) => void;
}) {
  const [permission, request] = useCameraPermissions(),
    [visible, show] = useState(false),
    [error, fail] = useState("");
  const active = useRef(false);
  function stop() {
    active.current = false;
    show(false);
  }
  return (
    <View>
      <Button
        title={label}
        onPress={async () => {
          fail("");
          try {
            if (!(permission?.granted || (await request()).granted)) {
              fail("Camera unavailable. Use manual entry.");
              return;
            }
            active.current = true;
            show(true);
          } catch {
            fail("Check camera permission or enter manually.");
          }
        }}
      />
      {!!error && <Text accessibilityRole="alert">{error}</Text>}
      {visible && (
        <Modal visible onRequestClose={stop}>
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            barcodeScannerSettings={{
              barcodeTypes: merchant
                ? ["qr"]
                : [
                    "qr",
                    "ean13",
                    "ean8",
                    "upc_a",
                    "upc_e",
                    "code128",
                    "code39",
                    "itf14",
                  ],
            }}
            onMountError={() => {
              stop();
              fail("Cannot open camera. Use manual entry.");
            }}
            onBarcodeScanned={({ data }) => {
              if (!active.current) return;
              stop();
              try {
                onCode(merchant ? signAddress(data) : scanCode(data));
              } catch (e: any) {
                fail(e.message);
              }
            }}
          />
          <Button title="Cancel scan" onPress={stop} />
        </Modal>
      )}
    </View>
  );
}
