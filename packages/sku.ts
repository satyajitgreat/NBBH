// Import identity only. Keep the original identifier in output and storage.
export const catalogueSkuKey = (sku: string) => sku.trim().toUpperCase();
export const catalogueText = (s: string, n: number) =>
  s.length > 0 &&
  s.length <= n &&
  s === s.trim() &&
  !/^[=+@-]/.test(s.normalize("NFKC")) &&
  !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(s);

export function aliasKey(label: string) {
  const name = label
    .normalize("NFKC")
    .trim()
    .replace(/\s+/gu, " ")
    .toLowerCase();
  return /^[\d x-]+$/.test(name) && /\d/.test(name)
    ? name.replace(/[ -]/g, "")
    : name;
}
export function validISBN(code: string) {
  if (/^(978|979)\d{10}$/.test(code))
    return (
      [...code].reduce((sum, c, i) => sum + Number(c) * (i % 2 ? 3 : 1), 0) %
        10 ===
      0
    );
  return (
    /^\d{9}[\dx]$/.test(code) &&
    [...code].reduce(
      (sum, c, i) => sum + (c === "x" ? 10 : Number(c)) * (10 - i),
      0,
    ) %
      11 ===
      0
  );
}
// A printed ISBN can contain separators that a barcode reader omits.
// Preserve exact matching for proprietary labels and unbarcoded SKUs.
export function matchesBookScan(barcode: string | null, sku: string, scan: string) {
  if (!barcode) return scan === sku;
  if (barcode === scan) return true;
  const isbn = aliasKey(barcode);
  return validISBN(isbn) && /^[0-9Xx][0-9Xx -]*$/.test(scan) && aliasKey(scan) === isbn;
}
