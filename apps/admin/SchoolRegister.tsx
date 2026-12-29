import { PrintLink } from "./PrintLanguage";
import React, { useState } from "react";
import { call } from "../../packages/api-client/browser";
import { money, useTask } from "../../packages/ui/shared";

export function SchoolRegister() {
  const [report, set] = useState<any>(),
    [schools, options] = useState<string[]>([]);
  const { run, busy, alert } = useTask();
  const filters = React.useRef<HTMLFormElement>(null);
  const load = () => {
    if (!filters.current || busy) return;
    const query: Record<string, string> = {};
    new FormData(filters.current).forEach((v, k) => {
      if (v) query[k] = String(v);
    });
    return run(async () => {
      set(undefined);
      const data = await call("schoolRegister", { query });
      options(data.schools);
      set({ ...data, query });
    });
  };
  return (
    <details
      className="box"
      onToggle={(e) => {
        if (e.target === e.currentTarget && e.currentTarget.open && !report)
          void load();
      }}
    >
      <summary>School register</summary>
      <form
        ref={filters}
        className="row"
        onChange={() => set(undefined)}
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
      >
        <label>
          School event
          <select disabled={busy} name="location">
            <option value="">All schools</option>
            {schools.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          From date (IST)
          <input disabled={busy} type="date" name="start" />
        </label>
        <label>
          Through date (IST)
          <input disabled={busy} type="date" name="end" />
        </label>
        <button disabled={busy}>Load school register</button>
      </form>
      {alert}
      {report && (
        <>
          <p>
            Cash shows gross receipts. Pickup refunds include family refunds and
            counter cancellations on the date paid. Net cash deducts returns and
            pickup refunds once. Group counts follow handover dates. Sunday
            activity is separate from weekly totals. UPI is excluded until
            verified school tenders are available. The Remaining pickups sheet
            shows current balances for receipts paid during the selected dates.
          </p>
          <PrintLink
            className="button"
            href={
              "/api/v1/reports/school-register.xlsx?" +
              new URLSearchParams(report.query)
            }
          >
            Download school register
          </PrintLink>
          {!report.days.length ? (
            <p>No activity for these filters.</p>
          ) : (
            <div
              role="region"
              aria-label="Daily school activity"
              tabIndex={0}
              style={{ overflowX: "auto" }}
            >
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
                      <th scope="col" key={h}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.days.map((d: any) => (
                    <tr key={JSON.stringify([d.school, d.day])}>
                      <td>
                        {d.school}
                        {d.byClass.length > 0 && (
                          <details>
                            <summary>Class breakdown</summary>
                            <ul>
                              {d.byClass.map((g: any) => (
                                <li key={g.label}>
                                  Class {g.label} · {g.full} full · {g.partial}{" "}
                                  partial
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </td>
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
                    <th scope="row" colSpan={2}>
                      Selected activity
                    </th>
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
