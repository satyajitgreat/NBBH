import React, { useMemo, useRef, useState } from "react";
import {
  decode,
  mappingTemplate,
  readMappingTemplate,
  fields,
  mapRows,
  suggest,
  table,
  type Mapping,
  type Table,
} from "../../packages/intake";
import {
  structured,
  asDelimited,
  type SourceBook,
} from "../../packages/source-table";
import { officeSource } from "../../packages/office-source";
import { ControlMapping } from "./ControlMapping";
import { StatementMap } from "./StatementMap";
export function ColumnMap({
  bank = false,
  apply,
  controls = false,
}: {
  apply: (csv: string) => void;
  controls?: boolean;
  bank?: boolean;
}) {
  const [book, openBook] = useState<SourceBook>(),
    [page, selectPage] = useState(0),
    [first, start] = useState(1),
    [last, end] = useState(2);
  const sheet = book?.sheets[page];
  const [raw, put] = useState(""),
    [sep, choose] = useState(""),
    [data, set] = useState<Table>(),
    [mapping, map] = useState<Mapping>(),
    [unit, change] = useState<"paise" | "rupees">("paise"),
    [error, report] = useState("");
  const serial = useRef(0);
  const preview = useMemo(
    () => (data && mapping ? mapRows(data, mapping, unit) : undefined),
    [data, mapping, unit],
  );
  function download(text: string, name: string) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([text], { type: "text/plain;charset=utf-8" }),
    );
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  function reset() {
    serial.current++;
    set(undefined);
    map(undefined);
    report("");
  }
  function inspect(text: string, delimiter: string) {
    reset();
    try {
      const result = table(text, delimiter);
      set(result);
      const guess = suggest(result.header);
      map(guess);
      change(
        /paise/i.test(result.header[guess.pricePaise] ?? "")
          ? "paise"
          : "rupees",
      );
    } catch (e: any) {
      report(e.message);
    }
  }
  return (
    <details>
      <summary>
        {bank
          ? "Map a bank or UPI statement"
          : controls
            ? "Map a legacy balance or directory"
            : "Map a file or pasted table"}
      </summary>
      <p>
        Select a local file or paste delimited text.{" "}
        {bank
          ? "Choose source units and inspect the totals before copying the draft."
          : controls
            ? "Choose the record type and check all fields before replacing the draft."
            : "Review the four mapped columns before copying them into the catalogue editor."}
      </p>
      <details>
        <summary>Supported sources and limits</summary>
        <p>
          Local reader 1 · Up to 4 MB per file, 100 columns and 5,000 data rows
          per selection. These previews stay in this browser.
        </p>
        <ul>
          <li>
            CSV, TSV and delimited text including Sheets exports. UTF-8 or
            UTF-16 with a byte order mark. A leading sep= declaration may specify a comma, tab, semicolon or pipe.
          </li>
          {!controls && !bank && <li>
            Catalogue mapping recognizes Hindi and Bengali headings. Use one
            digit system per price (0–9, ०–९ or ০–৯). Confirm rupees or paise
            before copying. Product and publisher codes stay unchanged.
          </li>}
          <li>
            XLSX and ODS literal sheets. DOCX and ODT simple tables only. Select
            the header and final row. Check raw numeric values against displayed
            prices. Use text for dates and codes with leading zeros.
          </li>
          <li>
            JSON array of flat records, optionally inside products, rows or
            items. JSON Lines with one flat object per line. Plain XML records and literal Excel XML worksheets with no formulas or hidden rows.
          </li>
          <li>
            dBASE III without memos. ASCII or Windows-1252 text. Deleted rows
            are omitted.
          </li>
          <li>
            Export older spreadsheets, binary workbooks, macro files, protected
            sheets and complex documents to literal CSV in a trusted
            environment. Use invoice review for scans and photos.
          </li>
        </ul>
      </details>
      <p>Do not include personal records or payment information.</p>
      <label>
        Source table file
        <input
          type="file"
          accept=".csv,.tsv,.txt,.xlsx,.ods,.docx,.odt,.json,.jsonl,.ndjson,.xml,.dbf"
          onChange={async (e) => {
            reset();
            put("");
            openBook(undefined);
            const current = serial.current;
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (!file) return;
            try {
              if (file.size > 4000000) throw Error("File exceeds 4 MB");
              const bytes = await file.arrayBuffer();
              if (current !== serial.current) return;
              const source = new Uint8Array(bytes);
              const detected =
                source[0] === 80 &&
                source[1] === 75 &&
                source[2] === 3 &&
                source[3] === 4
                  ? await officeSource(source)
                  : structured(source, decode, /\.(jsonl|ndjson)$/i.test(file.name));
              if (current !== serial.current) return;
              if (detected) {
                const ix = Math.max(
                  0,
                  detected.sheets.findIndex((x) => x.rows.length > 1),
                );
                openBook(detected);
                selectPage(ix);
                start(1);
                end(detected.sheets[ix].rows.length);
                return;
              }
              const text = decode(source);
              put(text);
              inspect(text, sep);
            } catch (e: any) {
              if (current === serial.current) report(e.message);
            }
          }}
        />
      </label>
      {book && sheet && (
        <section className="box">
          <h4>{book.format} · Local table preview</h4>
          <label>
            Source sheet or table
            <select
              aria-label="Source sheet or table"
              value={page}
              onChange={(e) => {
                reset();
                put("");
                const i = Number(e.target.value);
                selectPage(i);
                start(1);
                end(book.sheets[i].rows.length);
              }}
            >
              {book.sheets.map((s, i) => (
                <option key={i} value={i}>
                  {s.name} · {s.rows.length} rows
                </option>
              ))}
            </select>
          </label>
          {sheet.warnings.map((x) => (
            <p key={x}>{x}</p>
          ))}
          {sheet.rows.length < 2 ? (
            <p>
              Cannot map this table. Choose a visible literal range or export
              the values as CSV.
            </p>
          ) : (
            <>
              <label>
                Header row
                <input
                  type="number"
                  min={1}
                  max={sheet.rows.length - 1}
                  value={first}
                  onChange={(e) => {
                    reset();
                    put("");
                    start(Number(e.target.value));
                  }}
                />
              </label>
              <label>
                Final row
                <input
                  type="number"
                  min={first + 1}
                  max={sheet.rows.length}
                  value={last}
                  onChange={(e) => {
                    reset();
                    put("");
                    end(Number(e.target.value));
                  }}
                />
              </label>
              <p>Preview of up to five rows and eight columns</p>
              {sheet.rows
                .slice(Math.max(0, first - 1), Math.min(last, first + 4))
                .map((r, i) => (
                  <p key={i}>
                    {first + i} ·{" "}
                    {r
                      .slice(0, 8)
                      .map((x) => x.slice(0, 70))
                      .join(" | ")}
                  </p>
                ))}
              <button
                type="button"
                onClick={() => {
                  reset();
                  try {
                    const text = asDelimited(sheet.rows, first, last);
                    put(text);
                    choose("");
                    inspect(text, ",");
                  } catch (e: any) {
                    report(e.message);
                  }
                }}
              >
                Map selected records
              </button>
            </>
          )}
        </section>
      )}
      <label>
        Paste source rows
        <textarea
          rows={4}
          value={raw}
          maxLength={4000000}
          onChange={(e) => {
            reset();
            openBook(undefined);
            put(e.target.value);
          }}
        />
      </label>
      <label>
        Delimiter
        <select
          value={sep}
          onChange={(e) => {
            reset();
            choose(e.target.value);
          }}
        >
          {["", ",", "\t", ";", "|"].map((d, i) => (
            <option value={d} key={i}>
              {["Detect", "Comma", "Tab", "Semicolon", "Pipe"][i]}
            </option>
          ))}
        </select>
      </label>
      <button type="button" disabled={!raw} onClick={() => inspect(raw, sep)}>
        Inspect columns
      </button>
      {error && <p role="alert">{error}</p>}
      {controls && data && (
        <ControlMapping key={serial.current} data={data} apply={apply} />
      )}
      {bank && data && (
        <StatementMap data={data} key={serial.current} apply={apply} />
      )}
      {!controls && !bank && data && mapping && preview && (
        <>
          <p>
            {data.rows.length} source rows · {data.header.length} columns
          </p>
          <details>
            <summary>Reuse column selections</summary>
            <p>
              The template contains only the four column names and the price
              unit. Verify the amounts and unit before copying any rows.
            </p>
            <button
              type="button"
              onClick={() => {
                try {
                  download(
                    mappingTemplate(data, mapping, unit),
                    "catalogue-mapping.json",
                  );
                  report("");
                } catch (e: any) {
                  report(e.message);
                }
              }}
            >
              Save mapping template
            </button>
            <label>
              Apply a mapping template
              <input
                type="file"
                accept=".json"
                onChange={async (e) => {
                  const file = e.currentTarget.files?.[0];
                  e.currentTarget.value = "";
                  if (!file) return;
                  const current = ++serial.current;
                  map(Object.fromEntries(fields.map((k) => [k, -1])) as Mapping);
                  try {
                    if (file.size > 8192) throw Error();
                    const parsed = readMappingTemplate(await file.text(), data);
                    if (current !== serial.current) return;
                    report("");
                    map(parsed.mapping);
                    change(parsed.unit);
                  } catch {
                    if (current === serial.current) {
                      report(
                        "Template rejected. Verify the source column names and unit.",
                      );
                      map(
                        Object.fromEntries(
                          fields.map((k) => [k, -1]),
                        ) as Mapping,
                      );
                    }
                  }
                }}
              />
            </label>
          </details>
          {fields.map((k) => (
            <label key={k}>
              Map {k}
              <select
                value={mapping[k]}
                onChange={(e) => {
                  serial.current++;
                  map({ ...mapping, [k]: Number(e.target.value) });
                }}
              >
                <option value="-1">Choose column</option>
                {data.header.map((h, i) => (
                  <option value={i} key={i}>
                    {h} · {data.rows[0][i].slice(0, 40)}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label>
            Source price unit
            <select
              value={unit}
              onChange={(e) => {
                serial.current++;
                change(e.target.value as "paise" | "rupees");
              }}
            >
              <option value="paise">Paise</option>
              <option value="rupees">Rupees</option>
            </select>
          </label>
          {!!preview.errors.length && (
            <p role="alert">
              {preview.errors.length} records or settings need review
            </p>
          )}
          {!!preview.errors.length && (
            <button
              type="button"
              onClick={() =>
                download(preview.errors.join("\n"), "catalogue-issues.txt")
              }
            >
              Save all mapping issues
            </button>
          )}
          {preview.errors.slice(0, 20).map((x) => (
            <p key={x}>{x}</p>
          ))}
          {preview.csv && (
            <pre style={{ whiteSpace: "pre-wrap" }}>
              {preview.csv.split("\n").slice(0, 6).join("\n")}
            </pre>
          )}
          <button
            type="button"
            disabled={!preview.csv}
            onClick={() => apply(preview.csv)}
          >
            Copy mapped rows to editor
          </button>
        </>
      )}
    </details>
  );
}
