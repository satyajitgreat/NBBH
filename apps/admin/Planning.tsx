import { SubmitRequest } from "./Requisitions";
import React, { useState } from "react";
import { call } from "../../packages/api-client";
import { plan } from "../../packages/planning";
import { stamp, useTask } from "../../packages/ui/shared";

export function Forecast() {
  const [result, set] = useState<ReturnType<typeof plan>>();
  const [error, fail] = useState("");
  return (
    <details className="box">
      <summary>Estimate pupil demand</summary>
      <form
        className="stack"
        onChange={() => {
          set(undefined);
          fail("");
        }}
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          try {
            const percentages = String(data.get("shares"))
              .split(",")
              .map((s) => s.trim());
            if (
              percentages.length > 50 ||
              percentages.some((s) => !/^\d{1,3}(\.\d{1,2})?$/.test(s))
            )
              throw Error();
            set(
              plan(
                Number(data.get("previous")),
                Math.round(Number(data.get("retained")) * 100),
                Number(data.get("new")),
                percentages.map((s) => Math.round(Number(s) * 100)),
              ),
            );
          } catch {
            fail(
              "Enter up to 50 percentages adding to 100, with at most two decimal places each.",
            );
          }
        }}
      >
        <label>
          Previous pupils
          <input name="previous" type="number" min="0" max="1000000" required />
        </label>
        <label>
          Retention %
          <input
            name="retained"
            type="number"
            step="0.01"
            min="0"
            max="100"
            required
          />
        </label>
        <label>
          New pupils
          <input name="new" type="number" min="0" max="1000000" required />
        </label>
        <label>
          Group percentages in order
          <input name="shares" placeholder="60, 25, 15" required />
        </label>
        <button>Calculate forecast</button>
        {error && <p role="alert">{error}</p>}
        {result && (
          <div role="status">
            <b>{result.pupils} pupils expected</b>
            {result.units.map((n, i) => (
              <p key={i}>
                Group {i + 1} · {n} pupils
              </p>
            ))}
          </div>
        )}
        <small>
          This estimate does not change stock targets or place an order.
        </small>
      </form>
    </details>
  );
}
function ist(value: string | null) {
  return value
    ? new Date(Date.parse(value) + 19800000).toISOString().slice(0, 16)
    : "";
}
export function Planning({
  id,
  admin,
  reload,
}: {
  id: string;
  admin: boolean;
  reload: () => Promise<void>;
}) {
  const [data, set] = useState<any>();
  const { run, busy, alert } = useTask();
  const load = async () => set(await call("supplyPlan", { id }));
  return (
    <fieldset disabled={busy} className="stack">
      <button
        className="soft"
        onClick={() =>
          run(async () => {
            await load();
            await reload();
          })
        }
      >
        {data ? "Refresh supply plan" : "View supply plan"}
      </button>
      {alert}
      {data && (
        <>
          <h3>
            {data.skuId} · {data.locationId} · plan {data.version}
          </h3>
          {data.pending && (
            <p role="status">
              Recalculation pending. Refresh before using draft quantities.
            </p>
          )}
          <p>
            Target {data.target ?? "unset"} · Pack {data.pack} · Minimum order{" "}
            {data.minimum}
            {" · "}Needed by {data.neededBy ? stamp(data.neededBy) : "unset"}
          </p>
          {data.seasonal&&<p>Active seasonal rule {data.seasonal} · Trigger {data.threshold} · Source {data.source} · Lead {data.leadDays} days. Retire the rule in Administration before editing the base policy.</p>}
          {data.inbound > 0 && <p>Other planned inbound · {data.inbound}</p>}
          {!data.sources.length && (
            <p>No open approved purchases or transfers.</p>
          )}
          {data.sources.map((s: any, i: number) => (
            <div key={i} className="line">
              <b>
                {s.kind} · {s.reference}
              </b>{" "}
              · {s.remaining} due {stamp(s.expectedAt)} ·{" "}
              {s.status.replace("_", " ")}
            </div>
          ))}
          <small>
            Only timely deliveries reduce the draft. Incoming copies are
            unavailable until received.
          </small>
          {admin && <SubmitRequest key={data.version+"-"+data.history[0]?.revision} plan={data}/>}
          {admin && !data.seasonal && (
            <form
              className="stack"
              key={data.version}
              onSubmit={(event) => {
                event.preventDefault();
                const f = new FormData(event.currentTarget);
                const deadline = f.get("deadline");
                run(async () => {
                  await call("revisePlan", {
                    id,
                    version: data.version,
                    body: {
                      target: Number(f.get("target")),
                      pack: Number(f.get("pack")),
                      minimum: Number(f.get("minimum")),
                      neededBy: deadline
                        ? new Date(deadline + "+05:30").toISOString()
                        : null,
                      reason: f.get("reason"),
                    },
                  });
                  await load();
                  await reload();
                });
              }}
            >
              <label>
                Free stock target
                <input
                  name="target"
                  defaultValue={data.target ?? ""}
                  required
                  type="number"
                  min="0"
                  max="100000"
                />
              </label>
              <label>
                Purchase pack size
                <input
                  name="pack"
                  defaultValue={data.pack}
                  required
                  type="number"
                  min="1"
                  max="100000"
                />
              </label>
              <label>
                Minimum order quantity
                <input
                  name="minimum"
                  defaultValue={data.minimum}
                  required
                  type="number"
                  min="0"
                  max="100000"
                />
              </label>
              <label>
                Needed by (IST, optional)
                <input
                  name="deadline"
                  type="datetime-local"
                  defaultValue={ist(data.neededBy)}
                />
              </label>
              <label>
                Planning reason
                <input name="reason" required minLength={3} maxLength={300} />
              </label>
              <button>Save draft settings</button>
            </form>
          )}
          <details>
            <summary>Recent changes and draft revisions</summary>
            {data.changes.map((x: any) => (
              <p key={x.version}>
                Plan {x.version} · {stamp(x.changed)} · {x.actor} · {x.reason}
                {" · "}Target {x.target} · Pack {x.pack} · Minimum {x.minimum} ·{" "}
                {x.neededBy ? stamp(x.neededBy) : "No deadline"}
              </p>
            ))}
            {data.history.map((h: any) => (
              <p key={h.revision}>
                Draft {h.revision} · {stamp(h.updated)} · Need{" "}
                {h.need ?? "unset"}
                {" · "}Timely {h.timely} · Uncertain {h.uncertain} · Transfer{" "}
                {h.transfer} · Purchase {h.purchase ?? "unset"}
              </p>
            ))}
          </details>
        </>
      )}
    </fieldset>
  );
}
