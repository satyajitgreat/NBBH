// Local previews only. Return quoted text for the same mapping and review
// pipeline as pasted data. No file names or source bytes leave this module.
export type SourceSheet = {
  name: string;
  rows: string[][];
  warnings: string[];
};
export type SourceBook = { format: string; sheets: SourceSheet[] };
export function ensure(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message);
}
export function asDelimited(rows: string[][], first = 1, last = rows.length) {
  ensure(
    Number.isSafeInteger(first) &&
      Number.isSafeInteger(last) &&
      first > 0 &&
      first < last &&
      last <= rows.length &&
      last - first <= 5000,
    "Select a header and up to 5,000 following records",
  );
  const part = rows.slice(first - 1, last);
  const width = Math.max(...part.map((r) => r.length));
  ensure(width >= 4 && width <= 100, "Select a table with 4 to 100 columns");
  const result = part
    .map((r) =>
      Array.from({ length: width }, (_, i) => {
        const text = r[i] ?? "";
        ensure(
          text.length <= 500 &&
            !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text),
          "Oversized or invalid field",
        );
        return '"' + text.replaceAll('"', '""') + '"';
      }).join(","),
    )
    .join("\n");
  ensure(result.length <= 4000000, "Reduce the selected rows to 4 MB or less");
  return result;
}
type RecordData = Map<string, string>;
function flat(records: RecordData[], format: string): SourceBook {
  ensure(records.length && records.length <= 5000, "Choose 1 to 5,000 records");
  const header = [...records[0].keys()];
  ensure(
    header.length >= 4 && header.length <= 100,
    "Expected 4 to 100 fields",
  );
  return {
    format,
    sheets: [
      {
        name: "Records",
        warnings: [],
        rows: [
          header,
          ...records.map((row, index) => {
            ensure(
              row.size === header.length && header.every((h) => row.has(h)),
              "Fields differ in record " + (index + 1),
            );
            return header.map((h) => row.get(h)!);
          }),
        ],
      },
    ],
  };
}
function add(row: RecordData, key: string, value: string) {
  ensure(
    key.length > 0 &&
      key.length <= 120 &&
      key.trim() === key &&
      !row.has(key) &&
      !["__proto__", "prototype", "constructor"].includes(key) &&
      row.size < 100,
    "Duplicate or invalid field name",
  );
  ensure(value.length <= 500, "Field exceeds 500 characters");
  row.set(key, value);
}
// Parse just the documented flat subset. Numeric tokens remain decimal text.
// Duplicate decoded keys must be caught before an object parser overwrites them.
export function jsonRows(raw: string) {
  ensure(raw.length <= 4000000, "File exceeds 4 MB");
  let pos = 0;
  const fail = () =>
    Error("Expected a flat JSON array of records near character " + (pos + 1));
  function spaces() {
    while (pos < raw.length && /[ \r\n\t]/.test(raw[pos])) pos++;
  }
  function take(char: string) {
    spaces();
    if (raw[pos] !== char) return false;
    pos++;
    return true;
  }
  function need(char: string) {
    if (!take(char)) throw fail();
  }
  function string() {
    spaces();
    const start = pos;
    if (raw[pos++] !== '"') throw fail();
    while (pos < raw.length) {
      const c = raw[pos++];
      if (c === "\\") {
        pos++;
        continue;
      }
      if (c === '"') {
        try {
          return JSON.parse(raw.slice(start, pos)) as string;
        } catch {
          throw fail();
        }
      }
    }
    throw fail();
  }
  function value() {
    spaces();
    if (raw[pos] === '"') return string();
    const number = /(?:-?(?:0|[1-9]\d*)(?:\.\d+)?|true|false|null)/y;
    number.lastIndex = pos;
    const token = number.exec(raw);
    if (!token) throw fail();
    pos = number.lastIndex;
    return token[0] === "null" ? "" : token[0];
  }
  const wrapped = take("{");
  if (wrapped) {
    ensure(
      ["products", "items", "rows"].includes(string()),
      "Use a products, items or rows collection",
    );
    need(":");
  }
  need("[");
  const records: RecordData[] = [];
  if (!take("]")) {
    do {
      need("{");
      const row: RecordData = new Map();
      do {
        const key = string();
        need(":");
        add(row, key, value());
      } while (take(","));
      need("}");
      records.push(row);
      ensure(records.length <= 5000, "Split the JSON export at 5,000 records");
    } while (take(","));
    need("]");
  }
  if (wrapped) need("}");
  spaces();
  if (pos !== raw.length) throw fail();
  return flat(records, "JSON");
}
export function xmlDocument(raw: string) {
  ensure(
    raw.length <= 6000000 &&
      !raw.includes("\0") &&
      !/<!|<\?(?!xml\s)/i.test(raw),
    "Remove XML declarations of entities, comments and external instructions",
  );
  const doc = new DOMParser().parseFromString(raw, "application/xml");
  ensure(
    !doc.doctype && !doc.getElementsByTagName("parsererror").length,
    "Invalid XML",
  );
  return doc;
}
export function xmlRows(raw: string) {
  const root = xmlDocument(raw).documentElement;
  function container(element: Element) {
    ensure(
      !element.namespaceURI &&
        !element.attributes.length &&
        [...element.childNodes].every(
          (n) => n.nodeType === 1 || !n.textContent?.trim(),
        ),
      "Expected plain XML records without attributes or mixed content",
    );
    return [...element.children];
  }
  const list = container(root);
  ensure(list.length <= 5000, "Split XML at 5,000 records");
  return flat(
    list.map((element) => {
      ensure(element.tagName === list[0].tagName, "Use one type of XML record");
      const row: RecordData = new Map();
      for (const field of container(element)) {
        ensure(
          !field.childElementCount &&
            !field.attributes.length &&
            !field.namespaceURI,
          "Nested XML requires a flat export",
        );
        add(row, field.tagName, field.textContent ?? "");
      }
      return row;
    }),
    "XML",
  );
}
export function dbfRows(bytes: Uint8Array): SourceBook {
  ensure(
    bytes.byteLength >= 65 && bytes.length <= 4000000 && bytes[0] === 3,
    "Use a dBASE III table without memo fields",
  );
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(4, true),
    header = view.getUint16(8, true),
    width = view.getUint16(10, true);
  const end = header + count * width;
  ensure(
    count > 0 &&
      count <= 5000 &&
      header >= 65 &&
      header <= 3233 &&
      (header - 33) % 32 === 0 &&
      bytes[header - 1] === 13 &&
      (end === bytes.length ||
        (end + 1 === bytes.length && bytes[end] === 26)) &&
      !bytes[14] &&
      !bytes[15],
    "Incomplete, encrypted or unsupported DBF table",
  );
  const decoder = new TextDecoder("windows-1252", { fatal: true });
  const cols = [];
  let off = 1;
  for (let p = 32; p < header - 1; p += 32) {
    const name = decoder.decode(bytes.subarray(p, p + 11)).split("\0")[0];
    const kind = String.fromCharCode(bytes[p + 11]),
      size = bytes[p + 16];
    ensure(
      /^[A-Za-z_][A-Za-z_0-9]{0,9}$/.test(name) &&
        "CNDL".includes(kind) &&
        size > 0 &&
        size <= 254,
      "Unsupported DBF column",
    );
    cols.push({ name, kind, size, off });
    off += size;
  }
  ensure(
    off === width &&
      new Set(cols.map((c) => c.name.toUpperCase())).size === cols.length,
    "DBF column widths or names conflict",
  );
  const rows = [cols.map((c) => c.name)];
  let deleted = 0;
  for (let p = header; p < end; p += width) {
    if (bytes[p] === 42) {
      deleted++;
      continue;
    }
    ensure(bytes[p] === 32, "Invalid DBF record marker");
    rows.push(
      cols.map(({ kind, size, off }) => {
        const data = bytes.subarray(p + off, p + off + size);
        ensure(
          !data.some((x) => x < 32) &&
            ([3, 87].includes(bytes[29]) || data.every((x) => x < 128)),
          "Export DBF character fields as UTF-8 CSV",
        );
        const text = decoder.decode(data).trim();
        if (kind === "N" && text)
          ensure(/^-?\d+(?:\.\d+)?$/.test(text), "Invalid DBF numeric value");
        if (kind === "D" && text)
          ensure(/^\d{8}$/.test(text), "Invalid DBF date field");
        if (kind === "L" && text)
          ensure(/^[TFYN?]$/i.test(text), "Invalid DBF logical field");
        return text;
      }),
    );
  }
  ensure(rows.length > 1, "No active DBF records");
  return {
    format: "dBASE III",
    sheets: [
      {
        name: "Records",
        rows,
        warnings: deleted ? [deleted + " deleted records excluded"] : [],
      },
    ],
  };
}
export function structured(
  bytes: Uint8Array,
  decode: (bytes: Uint8Array) => string,
): SourceBook | null {
  if (bytes[0] === 3) return dbfRows(bytes);
  const raw = decode(bytes);
  if (/^\s*[\[{]/.test(raw)) return jsonRows(raw);
  if (/^\s*</.test(raw)) return xmlRows(raw);
  return null;
}
