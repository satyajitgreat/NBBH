import { requireExplicitAction } from "./explicitAction";
import { SubmitRequest } from "./Requisitions";
import React, { useEffect, useState } from "react";
import { call } from "../../packages/api-client/browser";
import { useDeskPosting } from "./useDeskPosting";
import { plan } from "../../packages/planning";
import { stamp } from "../../packages/ui/shared";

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
type PlanProps = {
  id: string;
  revision: number;
  admin: boolean;
  reload: () => Promise<{ items: { id: string; revision: number }[] } | undefined>;
};
export function Planning(props: PlanProps) {
  const [open, show] = useState(false);
  // Only open details need request recovery state on a large shortage list.
  return open ? (
    <OpenPlan {...props} />
  ) : (
    <button type="button" className="soft" onClick={() => show(true)}>
      View supply plan
    </button>
  );
}

function OpenPlan({ id, revision, admin, reload }: PlanProps) {
  const [data, set] = useState<any>();
  const [current, ready] = useState(false);
  const [receipt, record] = useState<{ draft: number; id: string }>();
  const { busy, pending, locked, feedback, refresh, submit } =
    useDeskPosting("plan");
  const load = async () => {
    ready(false);
    let plan = await call("supplyPlan", { id });
    const overview = await reload();
    // The worker can finish a recalculation between the two reads. Catch
    // up once, keeping the stale-draft guard if the revision changes again.
    const latest = overview?.items.find((row) => row.id === id);
    if (latest && latest.revision !== plan.history[0]?.revision)
      plan = await call("supplyPlan", { id });
    set(plan);
    ready(true);
  };
  useEffect(() => {
    refresh(load);
  }, []);
  const rejected = async () => ready(false);
  const draft = data?.history[0];
  const changed = data && draft?.revision !== revision;
  const send = (fields: FormData) => {
    submit(() => {
      const kind = fields.get("kind");
      return {
        op: "submitRequisition",
        id,
        version: draft.revision,
        body: {
          kind,
          quantity: kind === "PURCHASE" ? draft.purchase : draft.transfer,
          planVersion: data.version,
          expectedAt: new Date(fields.get("arrival") + "+05:30").toISOString(),
          reason: fields.get("reason"),
        },
        saved: (result) => record({ draft: draft.revision, id: result.id }),
        rejected,
        read: load,
      };
    });
  };
  return (
    <fieldset disabled={busy} className="stack">
      <button
        type="button"
        disabled={pending}
        className="soft"
        onClick={() => refresh(load)}
      >
        Refresh supply plan
      </button>
      {feedback}
      {receipt && (
        <p role="status">
          Request submitted for draft {receipt.draft} · {receipt.id}. Refresh
          requisitions to see the review.
        </p>
      )}
      {changed && !busy && !locked && (
        <p role="alert">
          Draft changed. Refresh the supply plan to check the latest quantities.
        </p>
      )}
      {data && (
        <div hidden={!current || locked || changed}>
          <div className="stack">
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
            {data.seasonal && (
              <p>
                Active seasonal rule {data.seasonal} · Trigger {data.threshold}{" "}
                · Source {data.source} · Lead {data.leadDays} days. Retire the
                rule in Administration before editing the base policy.
              </p>
            )}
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
            {admin && receipt?.draft !== draft?.revision && (
              <SubmitRequest
                key={data.version + "-" + draft?.revision}
                plan={data}
                send={send}
              />
            )}
            {admin && !data.seasonal && (
              <form onKeyDown={requireExplicitAction}
                className="stack"
                key={data.version}
                onSubmit={(event) => {
                  event.preventDefault();
                  const f = new FormData(event.currentTarget);
                  const deadline = f.get("deadline");
                  submit(() => ({
                    op: "revisePlan",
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
                    saved: () => {},
                    rejected,
                    read: load,
                  }));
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
                  {" · "}Target {x.target} · Pack {x.pack} · Minimum {x.minimum}{" "}
                  · {x.neededBy ? stamp(x.neededBy) : "No deadline"}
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
          </div>
        </div>
      )}
    </fieldset>
  );
}
