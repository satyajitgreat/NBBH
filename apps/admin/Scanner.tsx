import React, { useEffect, useRef, useState } from "react";
import { readPhoto, readQR } from "./qrReader";

type Props = {
  label: string;
  product?: boolean;
  onCode: (code: string) => void;
  photoLabel?: string;
  onStart?: () => void;
};
type Detection = { rawValue: string };
type NativeDetector = {
  new (options: { formats: string[] }): {
    detect: (video: HTMLVideoElement) => Promise<Detection[]>;
  };
  getSupportedFormats: () => Promise<string[]>;
};

// One gesture, one read. A scan fills an input and never submits a business command.
export function Scanner({
  label,
  product = false,
  onCode,
  photoLabel,
  onStart,
}: Props) {
  const [open, start] = useState(false),
    [message, notify] = useState("");
  const [loading, busy] = useState(false);
  const job = useRef(0);
  useEffect(
    () => () => {
      job.current++;
    },
    [],
  );
  const dialog = useRef<HTMLDialogElement>(null),
    video = useRef<HTMLVideoElement>(null);
  const read = useRef(onCode);
  read.current = onCode;
  const accept = (raw: string) => {
    const code = raw.trim();
    if (!/^[\w.-]{1,100}$/.test(code)) {
      notify("Unrecognised label. Check the printed ID.");
      return;
    }
    notify("Code read. Check the entry before continuing.");
    read.current(code);
  };
  async function photo(file: File) {
    const current = ++job.current;
    onStart?.();
    busy(true);
    notify("Reading photo…");
    try {
      const value = await readPhoto(file);
      if (current !== job.current) return;
      if (value) accept(value);
      else notify("No QR found. Photograph one clear label or type its ID.");
    } catch {
      if (current === job.current)
        notify(
          "Cannot read this photo. Try a JPEG or PNG up to 16 MB, or type the printed ID.",
        );
    } finally {
      if (current === job.current) busy(false);
    }
  }
  useEffect(() => {
    if (!open) return;
    const panel = dialog.current!,
      preview = video.current!;
    let stream: MediaStream | undefined,
      done = false,
      timer = 0;
    const stop = () => {
      done = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      preview.srcObject = null;
    };
    const finish = (msg: string) => {
      if (done) return;
      stop();
      notify(msg);
      start(false);
    };
    const fallback = photoLabel
      ? "Take a QR photo or type the printed ID."
      : "Enter the code manually or use a keyboard scanner.";
    const away = () => {
      if (document.hidden) finish("Scanner paused. " + fallback);
    };
    const close = () => finish("");
    const limit = window.setTimeout(
      () => finish("Scan timed out. " + fallback),
      45000,
    );
    document.addEventListener("visibilitychange", away);
    window.addEventListener("pagehide", close);
    panel.addEventListener("cancel", close);
    async function capture() {
      const Detector = (window as Window & { BarcodeDetector?: NativeDetector })
        .BarcodeDetector;
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        finish("Camera scanning unavailable. " + fallback);
        return;
      }
      panel.showModal();
      let detector: InstanceType<NativeDetector> | undefined;
      try {
        if (Detector) {
          const available = await Detector.getSupportedFormats();
          const formats = (
            product
              ? [
                  "ean_13",
                  "ean_8",
                  "upc_a",
                  "upc_e",
                  "code_128",
                  "code_39",
                  "qr_code",
                ]
              : ["qr_code"]
          ).filter((f) => available.includes(f));
          if (formats.length) detector = new Detector({ formats });
        }
      } catch {
        /* QR-only scans can still use the local decoder. */
      }
      if (done) return;
      if (!detector && product) {
        finish("Code format unsupported. " + fallback);
        return;
      }
      const canvas = document.createElement("canvas");
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      if (done) {
        stop();
        return;
      }
      preview.srcObject = stream;
      await preview.play();
      async function frame() {
        if (done) return;
        try {
          let value: string | null = null;
          if (detector) {
            try {
              const codes = await detector.detect(preview);
              if (codes.length === 1) value = codes[0].rawValue;
            } catch (error) {
              if (product) throw error;
              detector = undefined;
            }
          }
          if (!detector && !done) value = await readQR(preview, canvas);
          if (done) return;
          if (value) {
            finish("");
            accept(value);
            return;
          }
          timer = window.setTimeout(frame, 160);
        } catch {
          finish("Unable to read camera. " + fallback);
        }
      }
      await frame();
    }
    capture().catch((e) =>
      finish(
        (e?.name === "NotAllowedError"
          ? "Camera permission denied. "
          : "Camera unavailable. ") + fallback,
      ),
    );
    return () => {
      stop();
      window.clearTimeout(limit);
      document.removeEventListener("visibilitychange", away);
      window.removeEventListener("pagehide", close);
      panel.removeEventListener("cancel", close);
      if (panel.open) panel.close();
    };
  }, [open, product, photoLabel]);
  const file = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        disabled={loading || open}
        className={product ? "light" : ""}
        onClick={() => {
          onStart?.();
          notify("");
          start(true);
        }}
      >
        {label}
      </button>
      {photoLabel && (
        <>
          <button
            className="soft"
            disabled={loading || open}
            type="button"
            onClick={() => file.current?.click()}
          >
            {photoLabel}
          </button>
          <input
            ref={file}
            type="file"
            aria-label={photoLabel}
            hidden
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
            capture="environment"
            onChange={(e) => {
              const choice = e.target.files?.[0];
              e.target.value = "";
              if (choice) void photo(choice);
            }}
          />
        </>
      )}
      {message && <small role="status">{message}</small>}
      {open && (
        <dialog
          aria-label={label}
          ref={dialog}
          style={{ width: "min(90vw,420px)", borderRadius: 12 }}
        >
          <p>Centre one label in the frame. Images stay on this device.</p>
          <video
            ref={video}
            muted
            playsInline
            style={{ width: "100%", maxHeight: "55vh" }}
          />
          <button type="button" onClick={() => start(false)}>
            Stop camera
          </button>
        </dialog>
      )}
    </>
  );
}
