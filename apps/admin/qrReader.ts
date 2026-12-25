// Decode camera frames and photos entirely in the browser. Load jsQR only
// for a photo or a browser without native QR detection.
export async function readQR(
  source: HTMLVideoElement | HTMLImageElement,
  canvas: HTMLCanvasElement,
) {
  const width =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source.naturalWidth;
  const height =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source.naturalHeight;
  if (!width || !height) return null;
  const scale = Math.min(
    1,
    (source instanceof HTMLVideoElement ? 800 : 1600) / Math.max(width, height),
  );
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw Error("Canvas unavailable");
  context.drawImage(source, 0, 0, w, h);
  const { default: decode } = await import("jsqr");
  return (
    decode(context.getImageData(0, 0, w, h).data, w, h, {
      inversionAttempts: "dontInvert",
    })?.data ?? null
  );
}

export async function readPhoto(file: File) {
  if (
    file.size > 16 * 1024 * 1024 ||
    !/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type)
  )
    throw Error("Choose a supported photo up to 16 MB.");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return await readQR(image, document.createElement("canvas"));
  } finally {
    URL.revokeObjectURL(url);
  }
}
