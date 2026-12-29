import React, { useState } from "react";
import { call } from "../../packages/api-client";
import { stamp, useTask } from "../../packages/ui/shared";
export function ServiceBacklog() {
  const [rows, set] = useState<any[]>(),
    [loc, site] = useState(""),
    [kind, type] = useState(""),
    [query, find] = useState(""),
    [late, filter] = useState(false);
  const { run, alert, busy } = useTask();
  const visible = (rows ?? []).filter(
    (x) =>
      (!loc || x.loc === loc) &&
      (!kind || kind === x.kind) &&
      (!late || x.overdue || x.aged) &&
      [x.id, x.document, x.owner]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const options = (key: string) =>
    [...new Set((rows ?? []).map((x) => x[key]))].sort().map((x) => (
      <option key={x} value={x}>
        {x}
      </option>
    ));
  return (
    <details className="box">
      <summary data-guide="serviceBacklog">
        Open payment and service cases
      </summary>
      <p>
        Review open work before closing. One payment can have several issues.
        Use the original desk to investigate each record.
      </p>
      <button
        disabled={busy}
        type="button"
        onClick={() =>
          run(async () => {
            set(undefined);
            set((await call("serviceBacklog")).items);
            site("");
            type("");
            find("");
            filter(false);
          })
        }
      >
        Refresh open cases
      </button>
      {alert}
      {rows && (
        <>
          <label>
            Case location
            <select value={loc} onChange={(e) => site(e.target.value)}>
              <option value="">All locations</option>
              {options("loc")}
            </select>
          </label>
          <label>
            Case category
            <select value={kind} onChange={(e) => type(e.target.value)}>
              <option value="">All categories</option>
              {options("kind")}
            </select>
          </label>
          <label>
            Case reference or responsible staff
            <input value={query} onChange={(e) => find(e.target.value)} />
          </label>
          <label>
            <input
              type="checkbox"
              checked={late}
              onChange={(e) => filter(e.target.checked)}
            />
            Past deadline or open at least 24 hours
          </label>
          <p role="status">
            {visible.length} of {rows.length} open issues
          </p>
          {visible.map((x) => (
            <article key={x.kind + x.id}>
              <strong>
                {x.loc} · {x.kind.replaceAll("_", " ")} · {x.owner}
              </strong>
              <p>
                {x.overdue ? "Past deadline · " : ""}
                {x.aged ? "24h or more · " : ""}
                {x.since && "Since " + stamp(x.since)}{" "}
                {x.deadline && "Deadline " + stamp(x.deadline)}
              </p>
              <p>
                Case {x.id}
                {x.id !== x.document && " · Reference " + x.document}
              </p>
            </article>
          ))}
        </>
      )}
    </details>
  );
}
