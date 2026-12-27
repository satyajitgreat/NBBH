import React, { useState } from "react";
import { call } from "../../packages/api-client";
import { useTask } from "../../packages/ui/shared";
export function Seasonal() {
  const { busy, alert, run } = useTask(),
    [data, set] = useState<any>();
  async function load(location: string, cutoff?: string, after?: string) {
    const result = await call("seasonalReport", {
      query: {
        location,
        ...(cutoff ? { cutoff } : {}),
        ...(after ? { after } : {}),
      },
    });
    set(result);
  }
  return (
    <details className="box">
      <summary data-guide="seasonalReport">Seasonal demand by location</summary>
      <p>
        Gross units issued in 104 complete weeks before the chosen day in India.
        Missing weeks count as zero. Check for stockouts, closures, edition
        changes and missing records before planning purchases.
      </p>
      <fieldset disabled={busy}>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            set(undefined);
            run(() => load(String(f.get("location")), String(f.get("cutoff"))));
          }}
        >
          <label>
            Demand location
            <input name="location" required />
          </label>
          <label>
            First forecast day (defaults to today)
            <input type="date" name="cutoff" />
          </label>
          <button>Compare weekly forecasts</button>
        </form>
        {alert}
        {data && (
          <>
            <h3>
              {data.location} · Week starting {data.cutoff}
            </h3>
            <p>
              The smaller average error over weeks 53–91 selects last week or
              the same week last year. The final 13 weeks measure performance
              independently. Error is the average absolute difference in units.
              Estimates are advisory.
            </p>
            {!data.items.length && (
              <p>No issues for this location in the selected period.</p>
            )}
            {data.items.map((x: any) => (
              <details key={x.sku} className="box">
                <summary>
                  {x.sku} ·{" "}
                  {x.reason === "SPARSE"
                    ? "Withheld · fewer than eight active weeks in either year"
                    : x.reason
                      ? "Withheld · worse than last week"
                      : x.nextWeek + " units forecast"}
                </summary>
                <p>
                  {x.lagWeeks === 52 ? "Annual comparison" : "Last week"} ·
                  Error {x.validationMAE.toFixed(2)} · Last-week error{" "}
                  {x.baselineMAE.toFixed(2)}
                </p>
                <p>Oldest to newest</p>
                {[0, 1].map((y) => (
                  <p key={y}>
                    Year {y + 1} ·{" "}
                    {x.units.slice(y * 52, (y + 1) * 52).join(", ")}
                  </p>
                ))}
              </details>
            ))}
            {data.nextCursor && (
              <button
                onClick={() =>
                  run(() => load(data.location, data.cutoff, data.nextCursor))
                }
              >
                Next 100 titles
              </button>
            )}
          </>
        )}
      </fieldset>
    </details>
  );
}
