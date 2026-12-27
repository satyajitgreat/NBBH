// Import identity only. Keep the original identifier in output and storage.
export const catalogueSkuKey = (sku: string) => sku.trim().toUpperCase();
export const catalogueText = (s: string, n: number) =>
  s.length > 0 &&
  s.length <= n &&
  s === s.trim() &&
  !/^[=+@-]/.test(s.normalize("NFKC")) &&
  !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(s);
