// Trim fields after splitting so leading and trailing empty columns remain visible.
export function parseBooklistRows(text: string) {
  const rows = text.replace(/[\r\n]+$/, "").split(/\r\n?|\n/);
  if (rows.length > 100) throw Error("Use up to 100 unique SKUs.");
  const seen = new Set<string>();
  return rows.map((row, i) => {
    const [skuId, units, edition, optional, ...extra] = row.split("\t").map(s => s.trim());
    if (extra.length || !/^[\w.-]{1,100}$/.test(skuId) || seen.has(skuId) ||
        !/^(?:[1-9]\d?|100)$/.test(units) || !edition || edition.length > 80 ||
        !/^(?:yes|no)$/i.test(optional))
      throw Error("Check spreadsheet row " + (i + 1));
    seen.add(skuId);
    return { skuId, quantity: Number(units), edition, optional: optional.toLowerCase() === "yes" };
  });
}
