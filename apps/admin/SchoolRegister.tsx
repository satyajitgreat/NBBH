import React, { useState } from "react";
import { call } from "../../packages/api-client";
import { money, useTask } from "../../packages/ui/shared";

export function SchoolRegister() {
  const [report, set] = useState<any>(),
    [schools, options] = useState<string[]>([]);
  const { run, busy, alert } = useTask();
  const load = (query: Record<string, string>) =>
    run(async () => {
      const data = await call("schoolRegister", { query });
      options(data.schools);
      set({ ...data, query });
    });
  return (
    <details
      className="box"
      onToggle={(e) => {
        if (e.currentTarget.open && !report) void load({});
      }}
    >
      <summary>School register</summary>
      <form
        className="row"
        onChange={() => set(undefined)}
        onSubmit={(e) => {
          e.preventDefault();
          const query: Record<string, string> = {};
          new FormData(e.currentTarget).forEach((v, k) => {
            if (v) query[k] = String(v);
          });
          void load(query);
        }}
      >
        <label>
          School event
          <select name="location">
            <option value="">All schools</option>
            {schools.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          From date (IST)
          <input type="date" name="start" />
        </label>
        <label>
          Through date (IST)
          <input type="date" name="end" />
        </label>
        <button disabled={busy}>Load school register</button>
      </form>
      {alert}
      {report && (
        <>
          <p>
            Cash follows receipt dates. Group counts follow handover dates.
            Sunday activity is separate from weekly totals. UPI is excluded
            until verified school tenders are available.
          </p>
          <a
            className="button"
            href={
              "/api/v1/reports/school-register.xlsx?" +
              new URLSearchParams(report.query)
            }
          >
            Download school register
          </a>
          {!report.days.length ? (
            <p>No activity for these filters.</p>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table>
                <thead>
                  <tr>
                    {[
                      "School",
                      "Date IST",
                      "Full sets",
                      "Partial sets",
                      "Loose units",
                      "Cash",
                      "Card",
                      "Returns",
                      "Pickup refunds",
                      "Net cash",
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.days.map((d: any) => (
                    <tr key={JSON.stringify([d.school, d.day])}>
                      <td>{d.school}</td>
                      <td>
                        {d.day}
                        {d.sunday ? " · Sunday" : ""}
                      </td>
                      <td>{d.full}</td>
                      <td>{d.partial}</td>
                      <td>{d.loose}</td>
                      <td>{money(d.cash)}</td>
                      <td>{money(d.card)}</td>
                      <td>{money(d.refunds)}</td>
                      <td>{money(d.cancellations)}</td>
                      <td>{money(d.cash - d.refunds - d.cancellations)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th colSpan={2}>Selected activity</th>
                    {[
                      "full",
                      "partial",
                      "loose",
                      "cash",
                      "card",
                      "refunds",
                      "cancellations",
                      "net",
                    ].map((k, i) => {
                      const sum = report.days.reduce(
                        (n: number, d: any) =>
                          n +
                          (k === "net"
                            ? d.cash - d.refunds - d.cancellations
                            : d[k]),
                        0,
                      );
                      return <td key={k}>{i < 3 ? sum : money(sum)}</td>;
                    })}
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </>
      )}
    </details>
  );
}
