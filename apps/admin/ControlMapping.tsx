import React, { useState } from "react";
import {
  layouts,
  proposeColumns,
  mapControl,
  type Kind,
} from "../../packages/control-mapping";
import type { Table } from "../../packages/intake";
export function ControlMapping({
  data,
  apply,
}: {
  data: Table;
  apply: (value: string) => void;
}) {
  const [kind, choose] = useState<Kind | "">(""),
    [cols, set] = useState<Record<string, number>>({}),
    [unit, change] = useState<"" | "paise" | "rupees">("");
  const result = kind ? mapControl(data, kind, cols, unit) : undefined;
  return (
    <section className="box">
      <p>
        {data.rows.length} source rows. Use an explicit revision column, with 0
        for new parties or cash and bank aliases.
      </p>
      <label>
        Business record type
        <select
          aria-label="Business record type"
          value={kind}
          onChange={(e) => {
            const k = e.target.value as Kind | "";
            choose(k);
            set(k ? proposeColumns(k, data.header) : {});
            change("");
          }}
        >
          <option value="">Choose type</option>
          {Object.keys(layouts).map((k) => (
            <option value={k} key={k}>
              {k}
            </option>
          ))}
        </select>
      </label>
      {kind &&
        layouts[kind].map((key) => (
          <label key={key}>
            Map {key}
            <select
              aria-label={"Map " + key}
              value={cols[key]}
              onChange={(e) => set({ ...cols, [key]: Number(e.target.value) })}
            >
              <option value="-1">Select column</option>
              {data.header.map((h, i) => (
                <option key={h} value={i}>
                  {h} · {data.rows[0][i].slice(0, 45)}
                </option>
              ))}
            </select>
          </label>
        ))}
      {kind && layouts[kind].some((k) => k.endsWith("Paise")) && (
        <label>
          Source money unit
          <select
            aria-label="Source money unit"
            value={unit}
            onChange={(e) => change(e.target.value as typeof unit)}
          >
            <option value="">Select currency unit</option>
            <option value="rupees">Rupees</option>
            <option value="paise">Paise</option>
          </select>
        </label>
      )}
      {result && (
        <>
          {result.errors.slice(0, 10).map((x) => (
            <p key={x}>{x}</p>
          ))}
          {result.errors.length > 10 && (
            <p>{result.errors.length - 10} more issues</p>
          )}
          {result.sample.map((row, i) => (
            <p key={i}>{row}</p>
          ))}
          <button
            type="button"
            disabled={!result.csv}
            onClick={() => {
              if (
                confirm(
                  "Replace the current batch draft with these " +
                    data.rows.length +
                    " mapped rows?",
                )
              )
                apply(result.csv);
            }}
          >
            Copy mapped batch to review
          </button>
        </>
      )}
    </section>
  );
}
