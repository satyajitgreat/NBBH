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
// Parse each physical line independently. Wrapping the whole file in brackets
// could accidentally accept two records on one line or a partial final object.
export function jsonLines(raw: string): SourceBook {
  ensure(raw.length <= 4000000, "File exceeds 4 MB");
  const rows: RecordData[] = [];
  for (const line of raw.split(/\r\n?|\n/)) {
    if (!line.trim()) continue;
    ensure(rows.length < 5000, "Split JSON Lines at 5,000 records");
    const [keys, ...records] = jsonRows("[" + line + "]").sheets[0].rows;
    ensure(records.length === 1, "Use one object per line");
    rows.push(new Map(keys.map((key, i) => [key, records[0][i]])));
  }
  return flat(rows, "JSON Lines");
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
const spreadsheetNS = "urn:schemas-microsoft-com:office:spreadsheet";
// Only literal rectangular data. Unsupported row or column positions must
// never silently move a price into the neighbouring field.
function spreadsheetXml(root: Element): SourceBook {
  const children = (node: Element, name: string) =>
    [...node.children].filter(
      (x) => x.namespaceURI === spreadsheetNS && x.localName === name,
    );
  const sheets = children(root, "Worksheet");
  ensure(
    sheets.length > 0 && sheets.length <= 30,
    "Choose a workbook with 1 to 30 worksheets",
  );
  let count = 0;
  const names = new Set<string>();
  const attr = (el: Element, key: string) =>
    el.getAttributeNS(spreadsheetNS, key);
  for (const el of root.getElementsByTagName("*")) {
    ensure(
      ![...el.attributes].some(
        (a) =>
          [
            "Formula",
            "ArrayRange",
            "MergeAcross",
            "MergeDown",
            "HRef",
            "Hidden",
          ].includes(a.localName) ||
          (["Index", "Type", "StyleID"].includes(a.localName) &&
            a.namespaceURI !== spreadsheetNS),
      ) &&
        ![
          "Visible",
          "NamedRange",
          "QueryTable",
          "ProtectContents",
          "ExternalData",
        ].includes(el.localName),
      "Export formulas, hidden, linked, protected or merged cells as a literal table",
    );
  }
  return {
    format: "Excel XML",
    sheets: sheets.map((sheet) => {
      const name = attr(sheet, "Name")?.trim();
      ensure(
        name && name.length <= 100 && !names.has(name),
        "Provide distinct worksheet names",
      );
      names.add(name);
      const tables = children(sheet, "Table");
      ensure(tables.length === 1, "Expected one table per worksheet");
      const table = tables[0];
      ensure(
        !attr(table, "LeftCell") && !attr(table, "TopCell"),
        "Remove table offsets",
      );
      ensure(
        [...table.children].every(
          (x) =>
            x.namespaceURI === spreadsheetNS &&
            ["Row", "Column"].includes(x.localName),
        ),
        "Unexpected element in spreadsheet table",
      );
      const rows = children(table, "Row");
      ensure(
        rows.length >= 2 && rows.length <= 5001,
        "Select a header and up to 5,000 records",
      );
      return {
        name,
        warnings: [],
        rows: rows.map((row, i) => {
          const index = attr(row, "Index");
          ensure(
            index === null || index === String(i + 1),
            "Remove skipped rows from the export",
          );
          const result: string[] = [];
          const cells = children(row, "Cell");
          ensure(
            cells.length === row.children.length && cells.length > 0,
            "Expected literal cells in every row",
          );
          for (const cell of cells) {
            const raw = attr(cell, "Index");
            const column = raw === null ? result.length + 1 : Number(raw);
            ensure(
              Number.isInteger(column) &&
                column > result.length &&
                column <= 100,
              "Invalid or repeated cell position",
            );
            while (result.length < column - 1) result.push("");
            const data = children(cell, "Data")[0];
            ensure(
              !cell.children.length ||
                (cell.children.length === 1 && data && !data.children.length),
              "Export simple cells without embedded content",
            );
            const value = data?.textContent ?? "";
            const type = data && attr(data, "Type");
            ensure(
              !data ||
                type === "String" ||
                (type === "Number" &&
                  /^-?\d+(?:\.\d+)?$/.test(value) &&
                  !attr(cell, "StyleID")),
              "Export formatted numbers, dates and percentages as literal text",
            );
            ensure(value.length <= 500, "Oversized field");
            result.push(value);
          }
          count += result.length;
          ensure(count <= 100000, "Reduce the workbook to 100,000 cells");
          return result;
        }),
      };
    }),
  };
}
export function xmlRows(raw: string) {
  // Excel 2003 optionally declares its opening application. Discard only
  // this exact inert marker and still reject other processing instructions.
  const source = raw.replace(
    /^(\s*(?:<\?xml\s+[^?]*\?>\s*)?)<\?mso-application\s+progid="Excel\.Sheet"\s*\?>/,
    "$1",
  );
  const root = xmlDocument(source).documentElement;
  if (root.namespaceURI === spreadsheetNS && root.localName === "Workbook")
    return spreadsheetXml(root);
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
  lines = false,
): SourceBook | null {
  if (lines) return jsonLines(decode(bytes));
  if (bytes[0] === 3) return dbfRows(bytes);
  const raw = decode(bytes);
  if (/^\s*\{/.test(raw) && /\}[^\S\r\n]*[\r\n]+\s*\{/.test(raw))
    return jsonLines(raw);
  if (/^\s*[\[{]/.test(raw)) return jsonRows(raw);
  if (/^\s*</.test(raw)) return xmlRows(raw);
  return null;
}
