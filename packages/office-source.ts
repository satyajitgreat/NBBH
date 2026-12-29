import {
  ensure,
  xmlDocument,
  type SourceBook,
  type SourceSheet,
} from "./source-table.ts";
const decoder = new TextDecoder("utf-8", { fatal: true });
const invalid =
  "Use an unencrypted standard office export without active content";
const limit = "Split the workbook or export a smaller range as UTF-8 CSV";
// Strict ZIP subset. No extraction to disk. Bound both metadata and actual
// decompression, and verify every uncompressed member's checksum.
function crc32(bytes: Uint8Array) {
  let c = -1;
  for (const b of bytes) {
    c ^= b;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ -1) >>> 0;
}
export async function officeParts(bytes: Uint8Array) {
  ensure(bytes.length >= 22 && bytes.length <= 4000000, limit);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (p: number) => dv.getUint16(p, true),
    u32 = (p: number) => dv.getUint32(p, true);
  const end = bytes.length - 22;
  ensure(u32(end) === 0x06054b50 && !u32(end + 4) && !u16(end + 20), invalid);
  const count = u16(end + 10);
  let p = u32(end + 16),
    total = 0;
  ensure(
    count > 0 &&
      count <= 300 &&
      count === u16(end + 8) &&
      p + u32(end + 12) === end,
    invalid,
  );
  const start = p,
    seen = new Set<string>(),
    parts = new Map<string, Uint8Array>();
  let ranges: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    ensure(p + 46 <= end && u32(p) === 0x02014b50, invalid);
    const flags = u16(p + 8),
      method = u16(p + 10),
      crc = u32(p + 16),
      packed = u32(p + 20),
      size = u32(p + 24),
      n = u16(p + 28),
      at = u32(p + 42);
    const name = decoder.decode(bytes.subarray(p + 46, p + 46 + n));
    ensure(
      n > 0 &&
        n < 256 &&
        !(flags & ~0x80e) &&
        !u16(p + 34) &&
        [0, 8].includes(method) &&
        at + 30 <= start,
      invalid,
    );
    ensure(
      !/^(?:\/|[A-Za-z]:)|\\|\.\.|[\x00-\x1f]/.test(name) &&
        !seen.has(name.toLowerCase()),
      invalid,
    );
    seen.add(name.toLowerCase());
    ensure(
      !/(vbaProject|externalLinks|embeddings|activeX|connections\.xml|macrosheets|^Basic\/|^Scripts\/|^Object |customUI)/i.test(
        name,
      ),
      invalid,
    );
    ensure(
      u32(at) === 0x04034b50 &&
        u16(at + 6) === flags &&
        u16(at + 8) === method &&
        u16(at + 26) === n &&
        decoder.decode(bytes.subarray(at + 30, at + 30 + n)) === name,
      invalid,
    );
    // Only data-descriptor archives may defer the local checksum and sizes.
    if (!(flags & 8))
      ensure(u32(at + 14) === crc && u32(at + 18) === packed && u32(at + 22) === size, invalid);
    const begin = at + 30 + n + u16(at + 28);
    ensure(
      begin + packed <= start &&
        ranges.every(([a, b]) => begin + packed <= a || at >= b),
      invalid,
    );
    ranges.push([at, begin + packed]);
    total += size;
    ensure(
      size <= 6000000 && total <= 16000000 && size <= Math.max(1, packed) * 500,
      limit,
    );
    let data = bytes.slice(begin, begin + packed);
    if (method === 8) {
      const reader = new Blob([data])
        .stream()
        .pipeThrough(new DecompressionStream("deflate-raw"))
        .getReader();
      const out = new Uint8Array(size);
      let offset = 0;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          ensure(offset + value.length <= size, invalid);
          out.set(value, offset);
          offset += value.length;
        }
        ensure(offset === size, invalid);
      } finally {
        await reader.cancel().catch(() => {});
      }
      data = out;
    }
    ensure(
      data.length === size && crc32(data) === crc,
      "Office file checksum failed",
    );
    if (name.endsWith(".rels")) {
      const rel = xmlDocument(decoder.decode(data));
      for (const r of rel.documentElement.children)
        ensure(
          (r.getAttribute("TargetMode") ?? "Internal") === "Internal",
          invalid,
        );
    }
    if (name.endsWith(".xml") || name.endsWith(".rels") || name === "mimetype")
      parts.set(name, data);
    p += 46 + n + u16(p + 30) + u16(p + 32);
  }
  ensure(p === end && Math.min(...ranges.map(([a]) => a)) === 0, invalid);
  return (name: string, optional = false) => {
    ensure(parts.has(name) || optional, "Missing office member " + name);
    return decoder.decode(parts.get(name) ?? new Uint8Array());
  };
}
type ReadPart = Awaited<ReturnType<typeof officeParts>>;
const all = (node: Document | Element, name: string) =>
  Array.from(node.getElementsByTagNameNS("*", name));
const children = (node: Element, name: string) =>
  Array.from(node.children).filter((c) => c.localName === name);
const attr = (el: Element, name: string) =>
  Array.from(el.attributes).find((a) => a.localName === name)?.value;
const text = (el: Element, name: string) =>
  all(el, name)
    .map((v) => v.textContent ?? "")
    .join("");
function xlsx(read: ReadPart): SourceBook {
  const wb = xmlDocument(read("xl/workbook.xml"));
  const links = xmlDocument(read("xl/_rels/workbook.xml.rels"));
  const strings = read("xl/sharedStrings.xml", true);
  const values = strings
    ? all(xmlDocument(strings), "si").map((s) => text(s, "t"))
    : [];
  const styles = read("xl/styles.xml", true);
  const formats = styles
    ? all(xmlDocument(styles), "cellXfs").flatMap((x) =>
        children(x, "xf").map((f) => attr(f, "numFmtId") ?? "0"),
      )
    : ["0"];
  const refs = all(wb, "sheet");
  ensure(refs.length <= 50, limit);
  let cells = 0;
  const sheets: SourceSheet[] = [];
  const targets = new Set<string>();
  for (const ref of refs) {
    const name = attr(ref, "name") ?? "";
    const id = attr(ref, "id");
    const paths = all(links, "Relationship").filter(
      (r) => attr(r, "Id") === id,
    );
    ensure(name && id && paths.length === 1, invalid);
    const path = attr(paths[0], "Target") ?? "";
    ensure(/^(?:\/xl\/)?worksheets\/sheet[0-9]+\.xml$/.test(path), invalid);
    const target = path.startsWith("/") ? path.slice(1) : "xl/" + path;
    ensure(!targets.has(target) && !sheets.some(s => s.name.toLowerCase() === name.toLowerCase()), invalid);
    targets.add(target);
    const xml = xmlDocument(read(target));
    const rows: string[][] = [],
      warnings: string[] = [];
    if (attr(ref, "state") && attr(ref, "state") !== "visible")
      warnings.push("Hidden sheet");
    if (all(xml, "sheetFormatPr").some(el => ["true","1"].includes(attr(el,"zeroHeight") ?? "")))
      warnings.push("Hidden rows");
    if (all(xml, "mergeCell").length) warnings.push("Merged cells");
    if (
      all(xml, "col").some((c) =>
        ["true", "1"].includes(attr(c, "hidden") ?? ""),
      )
    )
      warnings.push("Hidden columns");
    if (all(xml, "f").length || all(xml,"c").some(c => attr(c,"t") === "str"))
      warnings.push("Formula cells");
    if (all(xml, "autoFilter").length) warnings.push("Filtered range");
    if (
      all(xml, "row").some((r) =>
        ["true", "1"].includes(attr(r, "hidden") ?? ""),
      )
    )
      warnings.push("Hidden rows");
    if (all(xml, "c").some((c) => ["d", "e"].includes(attr(c, "t") ?? "")))
      warnings.push("Dates or cell errors");
    if (
      all(xml, "c").some((c) => {
        if ((attr(c, "t") ?? "n") !== "n" || !text(c, "v")) return false;
        const style = attr(c, "s") ?? "0";
        return (
          !/^\d+$/.test(style) ||
          !["0", "1", "2", "3", "4"].includes(formats[Number(style)])
        );
      })
    )
      warnings.push(
        "Export formatted numbers, dates and percentages as literal text",
      );
    if (!warnings.length) {
      for (const r of all(xml, "row")) {
        const idx = Number(attr(r, "r") ?? rows.length + 1);
        ensure(
          Number.isInteger(idx) && idx > rows.length && idx <= 10000,
          limit,
        );
        while (rows.length < idx - 1) rows.push([]);
        const row: string[] = [];
        for (const c of children(r, "c")) {
          const coord = /^([A-Z]{1,2})(\d+)$/.exec(attr(c, "r") ?? "");
          ensure(coord && Number(coord[2]) === idx, invalid);
          const col = [...coord[1]].reduce(
            (n, k) => n * 26 + k.charCodeAt(0) - 64,
            0,
          );
          ensure(col > row.length && col <= 100 && ++cells <= 120000, limit);
          while (row.length < col - 1) row.push("");
          const kind = attr(c, "t") ?? "n",
            v = text(c, "v");
          ensure(["n", "s", "inlineStr", "b"].includes(kind) && children(c, "v").length <= 1, invalid);
          if (kind === "b") ensure(/^[01]$/.test(v), invalid);
          if (kind === "inlineStr") ensure(children(c, "is").length === 1 && !v, invalid);
          if (kind === "s")
            ensure(/^\d+$/.test(v) && values[Number(v)] !== undefined, invalid);
          const val =
            kind === "s"
              ? values[Number(v)]
              : kind === "inlineStr"
                ? text(c, "t")
                : v;
          ensure(val.length <= 500, limit);
          row.push(val);
        }
        rows.push(row);
      }
    }
    sheets.push({ name, rows, warnings });
  }
  return { format: "XLSX", sheets };
}
function documents(read: ReadPart): SourceBook {
  const doc = read("word/document.xml", true);
  const mime = read("mimetype", true);
  const ods = mime === "application/vnd.oasis.opendocument.spreadsheet";
  ensure(
    doc || ods || mime === "application/vnd.oasis.opendocument.text",
    invalid,
  );
  const xml = xmlDocument(doc || read("content.xml"));
  const tables = all(xml, doc ? "tbl" : "table");
  ensure(
    tables.length > 0 && tables.length <= 50,
    "Select a document with 1 to 50 simple tables",
  );
  for (const el of xml.getElementsByTagName("*")) {
    ensure(
      ![
        "script",
        "event-listeners",
        "table-source",
        "database-ranges",
        "instrText",
        "fldSimple",
        "object",
        "altChunk",
        "del",
        "ins",
      ].includes(el.localName) && attr(el, "href") === undefined,
      invalid,
    );
  }
  const repeat = (x: Element, n: string) => {
    const count = Number(attr(x, "number-" + n + "-repeated") ?? 1);
    ensure(
      Number.isSafeInteger(count) && count >= 1 && count <= 1048576,
      limit,
    );
    return count;
  };
  let cells = 0;
  const sheets = tables.map((t, index) => {
    const warnings: string[] = [],
      rows: string[][] = [];
    if (all(t, doc ? "tbl" : "table").length) warnings.push("Nested tables");
    if (["false", "0"].includes(attr(t, "display") ?? "")) warnings.push("Hidden table");
    if (["table-row-group", "table-column-group"].some(tag =>
      all(t, tag).some(group => ["false", "0"].includes(attr(group, "display") ?? ""))))
      warnings.push("Hidden groups");
    // Word can omit edge cells and wrap cells in content controls. Reading
    // only direct tc children would silently shift later prices or codes.
    if (doc && (all(t, "gridBefore").length || all(t, "gridAfter").length ||
        all(t, "tr").some(row => all(row,"tc").length !== children(row,"tc").length)))
      warnings.push("Skipped or wrapped cells");
    const name = attr(t, "name") ?? "Table " + (index + 1);
    if (
      all(t, "gridSpan").length ||
      all(t, "vMerge").length ||
      all(t, "hMerge").length ||
      all(t, "covered-table-cell").length
    )
      warnings.push("Merged cells");
    if (
      all(t, "table-column").some(
        (col) => (attr(col, "visibility") ?? "visible") !== "visible",
      ) ||
      all(t, "vanish").length
    )
      warnings.push("Hidden columns or text");
    const source = all(t, doc ? "tr" : "table-row");
    if (!warnings.length)
      for (const r of source) {
        if (
          (attr(r, "visibility") ?? "visible") !== "visible" ||
          all(r, "hidden").length
        ) {
          warnings.push("Hidden rows");
          break;
        }
        const row: string[] = [];
        for (const c of children(r, doc ? "tc" : "table-cell")) {
          if (
            attr(c, "formula") !== undefined ||
            attr(c, "number-columns-spanned") !== undefined ||
            attr(c, "number-rows-spanned") !== undefined
          ) {
            warnings.push("Formula or merged cells");
            break;
          }
          if (
            all(c, "p").length > 1 ||
            ["br", "tab", "line-break", "s", "cr", "sym"].some((tag) => all(c, tag).length)
          ) {
            warnings.push("Export multiline or spaced cells as plain text");
            break;
          }
          const kind = attr(c, "value-type") ?? "string";
          ensure(
            ["string", "float", "currency"].includes(kind),
            "Export dates and nonliteral values as text",
          );
          const val = doc ? text(c, "t") : (attr(c, "value") ?? text(c, "p"));
          const n = repeat(c, "columns");
          if (n + row.length > 100 && !val && c === r.lastElementChild) break;
          ensure(val.length <= 500 && n + row.length <= 100, limit);
          for (let j = 0; j < n; j++) row.push(val);
        }
        const copies = repeat(r, "rows");
        if (!row.some(Boolean) && r === source.at(-1)) break;
        cells += copies * row.length;
        ensure(cells <= 120000 && rows.length + copies <= 10000, limit);
        for (let j = 0; j < copies; j++) rows.push(row);
        if (warnings.length) break;
      }
    return { name, rows: warnings.length ? [] : rows, warnings };
  });
  return { format: doc ? "DOCX" : ods ? "ODS" : "ODT", sheets };
}
export async function officeSource(bytes: Uint8Array) {
  const read = await officeParts(bytes);
  const book = read("xl/workbook.xml", true) ? xlsx(read) : documents(read);
  ensure(book.sheets.length, "No sheets found");
  return book;
}
