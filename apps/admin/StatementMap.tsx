import React, { useState } from "react";
import { money } from "../../packages/ui/shared";
import {
  bankColumns,
  bankFields,
  readStatement,
  statementText,
} from "../../packages/statement-import";
import type { Table } from "../../packages/intake";
export function StatementMap({
  data,
  apply,
}: {
  data: Table;
  apply: (text: string) => void;
}) {
  const [options, set] = useState(() => bankColumns(data.header));
  let rows: ReturnType<typeof readStatement> = [],
    error = "";
  try {
    rows = readStatement(data, options);
  } catch (e: any) {
    error = e.message;
  }
  return (
    <section className="box">
      <label>
        Statement layout
        <select
          aria-label="Statement layout"
          value={options.split ? "split" : "amount"}
          onChange={(e) =>
            set({ ...options, split: e.target.value === "split" })
          }
        >
          <option value="split">Separate debit and credit</option>
          <option value="amount">Amount and direction</option>
        </select>
      </label>
      <label>
        Payment rail
        <select
          aria-label="Payment rail"
          value={options.rail}
          onChange={(e) =>
            set({ ...options, rail: e.target.value as typeof options.rail })
          }
        >
          <option value="column">Read column</option>
          <option value="BANK">All bank</option>
          <option value="UPI">All UPI</option>
        </select>
      </label>
      <label>
        Statement date format
        <select
          aria-label="Statement date format"
          value={options.date}
          onChange={(e) =>
            set({ ...options, date: e.target.value as typeof options.date })
          }
        >
          <option value="ISO">YYYY-MM-DD</option>
          <option value="DMY">DD/MM/YYYY or DD-MM-YYYY</option>
        </select>
      </label>
      <label>
        Statement money unit
        <select
          aria-label="Statement money unit"
          value={options.unit}
          onChange={(e) =>
            set({ ...options, unit: e.target.value as typeof options.unit })
          }
        >
          <option value="">Select unit</option>
          <option value="rupees">Rupees</option>
          <option value="paise">Paise</option>
        </select>
      </label>
      {bankFields(options).map((k) => (
        <label key={k}>
          Map {k}
          <select
            aria-label={"Map statement " + k}
            value={options.columns[k]}
            onChange={(e) =>
              set({
                ...options,
                columns: { ...options.columns, [k]: Number(e.target.value) },
              })
            }
          >
            {k === "reversalOf" && options.columns[k] === -2 && (
              <option value="-2" disabled>Choose the original reference column</option>
            )}
            <option value="-1">
              {k === "reversalOf" ? "No reversals" : "Choose column"}
            </option>
            {data.header.map((h, i) => (
              <option key={h} value={i}>
                {h} · {data.rows[0][i].slice(0, 50)}
              </option>
            ))}
          </select>
        </label>
      ))}
      {error ? (
        <p>{error}</p>
      ) : (
        <>
          <p>
            {rows.length} statement entries · Credits{" "}
            {money(
              rows.reduce(
                (s, x) => s + (x.direction === "IN" ? x.amountPaise : 0),
                0,
              ),
            )}{" "}
            · Debits{" "}
            {money(
              rows.reduce(
                (s, x) => s + (x.direction === "OUT" ? x.amountPaise : 0),
                0,
              ),
            )}
          </p>
          <button type="button" onClick={() => apply(statementText(rows))}>
            Copy mapped statement to draft
          </button>
        </>
      )}
    </section>
  );
}
