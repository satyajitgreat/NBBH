import { requireExplicitAction } from "./explicitAction";
import {PrintLink} from "./PrintLanguage";
import React, { useEffect, useState } from "react";
import { call, Operation } from "../../packages/api-client";
import { money, stamp, useTask } from "../../packages/ui/shared";

function Cartons({ open }: { open: any[] }) {
  const [count, set] = useState(0);
  return (
    <div className="stack">
      <small>
        For boxed shipments, enter the delivery totals above and divide every
        copy among the cartons below.
      </small>
      {Array.from({ length: count }, (_, i) => (
        <fieldset className="stack" key={i}>
          <legend>Carton {i + 1}</legend>
          <label>
            Carton ID {i + 1}
            <input name={"carton" + i} required pattern="[A-Za-z0-9._\-]+" />
          </label>
          {open.map((l, j) => (
            <label key={l.skuId}>
              Carton {i + 1} · {l.skuId}
              <input
                type="number"
                name={"box" + i + "_" + j}
                min={0}
                max={l.remaining}
                defaultValue={0}
                required
              />
            </label>
          ))}
        </fieldset>
      ))}
      <button
        type="button"
        className="light"
        disabled={count >= 50}
        onClick={() => set(count + 1)}
      >
        Add carton
      </button>
      {count > 0 && (
        <button type="button" className="light" onClick={() => set(count - 1)}>
          Remove last carton
        </button>
      )}
    </div>
  );
}
function cartonFields(fields: Record<string, FormDataEntryValue>, open: any[]) {
  const cartons = [];
  for (let i = 0; fields["carton" + i]; i++)
    cartons.push({
      reference: fields["carton" + i],
      lines: open
        .map((l, j) => ({
          skuId: l.skuId,
          quantity: Number(fields["box" + i + "_" + j]),
        }))
        .filter((l) => l.quantity > 0),
    });
  return cartons.length ? { cartons } : {};
}
export function WorkOrders({
  pack = false,
  user,
  recipes,
  labels,
  reload,
  revision = 0,
}: {
  pack?: boolean;
  user: string;
  recipes?: any[];
  labels?: (a: any[]) => void;
  reload: () => Promise<void>;
  revision?: number;
}) {
  const [rows, setRows] = useState(1);
  const [items, set] = useState<any[]>([]);
  const { run, busy, alert } = useTask();
  const [blocked, block] = useState(false);
  const attempts = React.useRef(new Map<string, {intent:string; key:string}>());
  const list = async () => {
    block(true);
    set((await call(pack ? "packingRequests" : "creditQuotes")).items);
    block(false);
  };
  useEffect(() => {
    run(list);
  }, [revision]);
  const action = async (op: Operation, body: any, x?: any) => {
    const scope = op + "/" + (x?.id ?? "");
    const intent = JSON.stringify([x?.version, body]);
    const previous = attempts.current.get(scope);
    const attempt = previous?.intent === intent ? previous : {intent, key:crypto.randomUUID()};
    attempts.current.set(scope, attempt);
    const result = await call(op, { body, id: x?.id, version: x?.version, key:attempt.key });
    attempts.current.delete(scope);
    if (result.items) labels?.(result.items);
    await list();
    await reload();
  };
  const title = pack ? "Packing requests" : "Credit quotations";
  return (
    <details className="box">
      <summary>{title}</summary>
      <fieldset className="stack" disabled={busy}>
        <button className="light" onClick={() => run(list)}>
          Refresh {title.toLowerCase()}
        </button>
        {alert}
        {blocked && !busy && <p role="alert">Refresh {title.toLowerCase()} before continuing.</p>}
        <fieldset className="stack" disabled={blocked}>
        {recipes && (
          <form onKeyDown={requireExplicitAction}
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const f = e.currentTarget,
                body: any = Object.fromEntries(new FormData(f));
              const fields = new FormData(f);
              const plans = fields.getAll("recipeId").map((recipeId, i) => ({
                recipeId,
                target: Number(fields.getAll("target")[i]),
              }));
              delete body.recipeId;
              delete body.target;
              body.plans = plans;
              body.expires = new Date(body.expires + "+05:30").toISOString();
              run(async () => {
                await action("requestPacking", body);
                f.reset();
                setRows(1);
              });
            }}
          >
            {Array.from({ length: rows }, (_, i) => (
              <div key={i} className="stack">
                <label>
                  School recipe
                  <select name="recipeId" required defaultValue="">
                    <option value="" disabled>Choose recipe</option>
                    {recipes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.id} · {r.sealed} ready · {r.buildable} buildable
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Target including ready bags
                  <input
                    name="target"
                    type="number"
                    required
                    min={1}
                    max={5000}
                  />
                </label>
              </div>
            ))}
            <button
              type="button"
              className="light"
              disabled={rows >= Math.min(50, recipes.length)}
              onClick={() => setRows(rows + 1)}
            >
              Add recipe
            </button>
            {rows > 1 && (
              <button
                type="button"
                className="light"
                onClick={() => setRows(rows - 1)}
              >
                Remove last recipe
              </button>
            )}
            <small>
              Request up to 50 additional bags. Loose copies remain available
              until sealing.
            </small>
            <label>
              Batch request reference
              <input name="reference" required />
            </label>
            <label>
              Pack before (IST)
              <input type="datetime-local" name="expires" required />
            </label>
            <label>
              Batch justification
              <input name="reason" minLength={3} required />
            </label>
            <button>Request packing</button>
          </form>
        )}
        {!items.length && <small>No records yet.</small>}
        {items.map((x) => {
          const d = x.detail;
          const open = pack
            ? []
            : d.lines
                .map((l: any) => ({
                  ...l,
                  remaining:
                    l.quantity -
                    x.deliveries.reduce(
                      (n: number, y: any) =>
                        n +
                        (y.lines.find((z: any) => z.skuId === l.skuId)
                          ?.quantity ?? 0),
                      0,
                    ),
                }))
                .filter((l: any) => l.remaining > 0);
          const unheld = [
            "ACCEPTED",
            "CREDIT_APPROVED",
            "CREDIT_DECLINED",
          ].includes(x.state);
          const pending = x.stockHolds.filter((s: any) => s.unallocated > 0);
          const held = ["RESERVED", "PARTIAL"].includes(x.state);
          const ready = (l: any) =>
            held && (d.channel !== "ROUTED"||d.stockFrom)
              ? (x.stockHolds.find((s: any) => s.skuId === l.skuId)
                  ?.available ?? 0)
              : l.remaining;
          return (
            <article className="box stack" key={x.id + ":" + x.version}>
              <b>
                {x.number} · {x.reference} · {x.state}
              </b>
              <small>
                {x.loc} · {x.maker} · {x.reason} · Valid until{" "}
                {stamp(x.expires)}
              </small>
              {pack ? (
                <>
                  {(d.plans ?? [d]).map((p: any) => (
                    <strong key={p.recipeId}>
                      {p.recipeId} · {p.target} target − {p.sealed} ready ={" "}
                      {p.quantity} to pack
                    </strong>
                  ))}
                  {d.components.map((c: any) => (
                    <div key={c.skuId}>
                      {c.skuId} · {c.title} {c.edition} · {c.required} required
                      · {c.free} free · {c.allocated} planned elsewhere
                    </div>
                  ))}
                </>
              ) : (
                <>
                  <strong>
                    {d.debtor} · {d.channel} {d.channel==="ROUTED"&&" · "+(d.stockFrom??"Publisher direct")} · {money(d.invoice)} · Due{" "}
                    {d.dueDate}
                  </strong>
                  <small>
                    Collection authority {d.authority} · Cost {money(d.cost)}
                  </small>
                  {d.lines.map((l: any) => (
                    <div key={l.skuId}>
                      {l.skuId} · {l.quantity} × {money(l.unitPaise)} · Unit
                      cost {money(l.costPaise)}
                    </div>
                  ))}
                  {x.customerOrder && <p>Customer PO {x.customerOrder}</p>}
                </>
              )}
              {(pack
                ? ["APPROVED", "PACKED"]
                : [
                    "APPROVED",
                    "ACCEPTED",
                    "CREDIT_APPROVED",
                    "CREDIT_REVIEW",
                    "CREDIT_DECLINED",
                    "RESERVED",
                    "PARTIAL",
                    "RELEASED",
                    "DELIVERED",
                  ]
              ).includes(x.state) && (
                <PrintLink
                  className="button"
                  href={
                    "/api/v1/" +
                    (pack ? "packing-requests/" : "credit-quotes/") +
                    x.id +
                    (pack ? "/slip.xlsx" : "/quotation.xlsx")
                  }
                >
                  {pack
                    ? "Download packing slip"
                    : "Download customer quotation"}
                </PrintLink>
              )}
              {x.history.map((h: any, i: number) => (
                <small key={i}>
                  {h.state} · {h.actor} · {stamp(h.posted)} · {h.reason}
                </small>
              ))}
              {x.state === "SUBMITTED" && !recipes && user !== x.maker && (
                <form onKeyDown={requireExplicitAction}
                  className="stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const reason = new FormData(e.currentTarget).get("reason");
                    const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
                    if (decision !== "approve" && decision !== "reject") return;
                    const approve = decision === "approve";
                    run(() =>
                      action(
                        pack ? "packingDecision" : "quoteDecision",
                        { approve, reason },
                        x,
                      ),
                    );
                  }}
                >
                  <label>
                    Review note
                    <input name="reason" minLength={3} required />
                  </label>
                  <button value="approve">
                    Approve {pack ? "packing" : "quotation"}
                  </button>
                  <button value="reject" className="light">
                    Reject {pack ? "packing" : "quotation"}
                  </button>
                </form>
              )}
              {x.state === "APPROVED" && recipes && (
                <button
                  onClick={() => {
                    if (
                      confirm(
                        "Have you checked the editions and physically sealed this batch?",
                      )
                    )
                      run(() => action("fulfilPacking", { checked: true }, x));
                  }}
                >
                  Seal approved batch
                </button>
              )}
              {recipes && x.bags.length > 0 && (
                <button onClick={() => labels?.(x.bags)}>
                  Show batch labels
                </button>
              )}
              {!pack && (
                <>
                  {x.reservedPaise > 0 && (
                    <strong>
                      Reserved credit {money(x.reservedPaise)} including
                      unposted deliveries
                    </strong>
                  )}
                  {x.deliveries.map((y: any) => (
                    <div key={y.id}>
                      {y.reference} · {y.proof} ·{" "}
                      {y.confirmed ? "Posted" : "Pending posting"} ·{" "}
                      {y.lines
                        .map((l: any) => l.skuId + " × " + l.quantity)
                        .join(", ")}
                      {y.cartons.map((c: any) => (
                        <small key={c.reference}>
                          Carton {c.reference} ·{" "}
                          {c.lines
                            .map((l: any) => l.skuId + " × " + l.quantity)
                            .join(", ")}
                        </small>
                      ))}
                      <PrintLink
                        className="button"
                        href={
                          "/api/v1/credit-deliveries/" + y.id + "/challan.xlsx"
                        }
                      >
                        Download challan {y.reference}
                      </PrintLink>
                    </div>
                  ))}
                  {x.credit && (
                    <small>
                      Party limit {money(x.credit.limitPaise)} · Debt and
                      commitments {money(x.credit.usedPaise)}
                      {unheld || x.state === "CREDIT_REVIEW"
                        ? " · Additional credit needed " +
                          money(
                            Math.max(
                              0,
                              x.credit.usedPaise +
                                d.invoice -
                                x.credit.limitPaise,
                            ),
                          )
                        : " · Exception used at reservation " +
                          money(x.credit.excessPaise)}
                    </small>
                  )}
                  {x.exception && (
                    <small>
                      Exception request · {money(x.exception.amountPaise)} ·{" "}
                      {x.exception.requester} · {x.exception.reason} · Use by{" "}
                      {stamp(x.exception.expires)}
                    </small>
                  )}
                  {unheld && (
                    <details key={"exception" + x.version}>
                      <summary>Request credit exception</summary>
                      <form onKeyDown={requireExplicitAction}
                        className="stack"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const f = new FormData(e.currentTarget);
                          run(() =>
                            action(
                              "requestCreditException",
                              {
                                reason: f.get("reason"),
                                expires: new Date(
                                  f.get("until") + "+05:30",
                                ).toISOString(),
                                amountPaise: Math.round(
                                  Number(f.get("amount")) * 100,
                                ),
                              },
                              x,
                            ),
                          );
                        }}
                      >
                        <label>
                          Additional credit limit for this order (INR)
                          <input
                            name="amount"
                            type="number"
                            min="0.01"
                            max={d.invoice / 100}
                            step="0.01"
                            required
                          />
                        </label>
                        <label>
                          Exception expiry (IST)
                          <input type="datetime-local" name="until" required />
                        </label>
                        <label>
                          Exception justification
                          <input name="reason" required minLength={3} />
                        </label>
                        <button>Submit exception</button>
                      </form>
                    </details>
                  )}
                  {x.state === "CREDIT_REVIEW" &&
                    x.exception.requester !== user && (
                      <form onKeyDown={requireExplicitAction}
                        className="stack"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const reason = new FormData(e.currentTarget).get(
                            "reason",
                          );
                          const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
                          if (decision !== "approve" && decision !== "reject") return;
                          const approve = decision === "approve";
                          run(() =>
                            action(
                              "reviewCreditException",
                              { approve, reason },
                              x,
                            ),
                          );
                        }}
                      >
                        <label>
                          Exception decision reason
                          <input name="reason" required minLength={3} />
                        </label>
                        <button value="approve">
                          Approve credit exception
                        </button>
                        <button value="reject" className="light">
                          Decline credit exception
                        </button>
                      </form>
                    )}
                  {x.stockHolds.map((s: any) => (
                    <small key={s.skuId}>
                      {s.skuId} · {s.available} ready to pick · {s.unallocated}{" "}
                      unallocated · {s.free} free at {d.stockFrom ?? "shop"}
                    </small>
                  ))}
                  {(unheld || held) && pending.length > 0 && (
                    <details key={"hold" + x.version}>
                      <summary>
                        {held
                          ? "Add reserved copies"
                          : "Reserve selected copies"}
                      </summary>
                      <form onKeyDown={requireExplicitAction}
                        className="stack"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const f = new FormData(e.currentTarget);
                          const lines = pending
                            .map((s: any, i: number) => ({
                              skuId: s.skuId,
                              quantity: Number(f.get("q" + i)),
                            }))
                            .filter((l: any) => l.quantity > 0);
                          run(() =>
                            action(
                              "reserveCredit",
                              { reason: f.get("reason"), lines },
                              x,
                            ),
                          );
                        }}
                      >
                        <small>
                          The first reservation commits credit for the full
                          order. Enter zero to leave a title on backorder.
                        </small>
                        {pending.map((s: any, i: number) => (
                          <label key={s.skuId}>
                            Reserve {s.skuId}
                            <input
                              name={"q" + i}
                              type="number"
                              min={0}
                              max={Math.min(s.free, s.unallocated)}
                              defaultValue={Math.min(s.free, s.unallocated)}
                              required
                            />
                          </label>
                        ))}
                        <label>
                          Allocation reason
                          <input name="reason" minLength={3} required />
                        </label>
                        <button>Hold selected copies</button>
                      </form>
                    </details>
                  )}
                  {unheld && (
                    <>
                      <small>
                        First delivery automatically reserves the full order.
                        Direct publisher deliveries reserve credit only.
                      </small>
                      <button
                        type="button"
                        onClick={() => {
                          const reason = prompt("Reservation reason");
                          if (reason)
                            run(() => action("reserveCredit", { reason }, x));
                        }}
                      >
                        Reserve order
                      </button>
                    </>
                  )}
                  {(held || unheld || x.state === "CREDIT_REVIEW") && (
                    <>
                      {held && (d.channel !== "ROUTED"||d.stockFrom) && (
                        <PrintLink
                          className="button"
                          href={"/api/v1/credit-quotes/" + x.id + "/pick.xlsx"}
                        >
                          Download remaining pick list
                        </PrintLink>
                      )}
                      <button
                        type="button"
                        className="light"
                        disabled={x.deliveries.some((y: any) => !y.confirmed)}
                        onClick={() => {
                          const reason = prompt(
                            "Close the undelivered balance permanently. Enter the cancellation evidence",
                          );
                          if (reason)
                            run(() => action("releaseCredit", { reason }, x));
                        }}
                      >
                        Release undelivered balance
                      </button>
                    </>
                  )}
                </>
              )}
              {!pack &&
                [
                  "APPROVED",
                  "ACCEPTED",
                  "CREDIT_APPROVED",
                  "CREDIT_DECLINED",
                  "RESERVED",
                  "PARTIAL",
                ].includes(x.state) && (
                  <form onKeyDown={requireExplicitAction}
                    key={x.version}
                    className="stack"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const fields = Object.fromEntries(
                        new FormData(e.currentTarget),
                      );
                      run(() =>
                        action(
                          x.state === "APPROVED"
                            ? "acceptCreditQuote"
                            : "deliverCreditQuote",
                          x.state === "APPROVED"
                            ? fields
                            : {
                                reference: fields.reference,
                                proof: fields.proof,
                                ...cartonFields(fields, open),
                                lines: open
                                  .map((l: any, i: number) => ({
                                    skuId: l.skuId,
                                    quantity: Number(fields["units" + i]),
                                  }))
                                  .filter((l: any) => l.quantity > 0),
                              },
                          x,
                        ),
                      );
                    }}
                  >
                    {x.state === "APPROVED" ? (
                      <>
                        <label>
                          Customer PO reference
                          <input name="customerOrder" required />
                        </label>
                        <label>
                          Acceptance evidence
                          <input name="reason" minLength={3} required />
                        </label>
                        <button>Record customer PO</button>
                      </>
                    ) : (
                      <>
                        <label>
                          Delivered invoice reference
                          <input name="reference" required />
                        </label>
                        <label>
                          Delivery proof reference
                          <input name="proof" required />
                        </label>
                        <small>
                          Enter zero for titles staying on backorder.
                        </small>
                        {open.map((l: any, i: number) => (
                          <label key={l.skuId}>
                            Deliver {l.skuId} · {l.remaining} remaining
                            <input
                              type="number"
                              name={"units" + i}
                              min={0}
                              max={ready(l)}
                              defaultValue={ready(l)}
                              required
                            />
                          </label>
                        ))}
                        {d.channel === "WHOLESALE" && <Cartons open={open} />}
                        <button disabled={!open.some((l: any) => ready(l) > 0)}>
                          Prepare delivery for independent posting
                        </button>
                      </>
                    )}
                  </form>
                )}
              {["SUBMITTED", "APPROVED"].includes(x.state) &&
                (!recipes || x.maker === user) && (
                  <button
                    className="light"
                    onClick={() => {
                      const reason = prompt("Reason for cancellation");
                      if (reason)
                        run(() =>
                          action(
                            pack ? "cancelPacking" : "cancelCreditQuote",
                            { reason },
                            x,
                          ),
                        );
                    }}
                  >
                    Cancel {pack ? "packing request" : "quotation"}
                  </button>
                )}
            </article>
          );
        })}
        </fieldset>
      </fieldset>
    </details>
  );
}

export function Amendment({
  order: p,
  reload,
}: {
  order: any;
  reload: () => Promise<void>;
}) {
  const { run, alert, busy } = useTask();
  const [cancel, set] = useState(false);
  const [saved, done] = useState(false);
  return (
    <details>
      <summary>Change supplier commitment</summary>
      <form onKeyDown={requireExplicitAction}
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          run(async () => {
            await call("amendPurchase", {
              id: p.id,
              version: p.version,
              body: {
                cancel,
                reference: f.get("reference"),
                reason: f.get("reason"),
                expectedAt: cancel
                  ? null
                  : new Date(f.get("arrival") + "+05:30").toISOString(),
                lines: cancel
                  ? []
                  : p.lines.map((l: any, i: number) => ({
                      skuId: l.skuId,
                      quantity: Number(f.get("q" + i)),
                    })),
              },
            });
            done(true);
            await reload();
          });
        }}
      >
        {!p.received && (
          <label>
            <input
              type="checkbox"
              checked={cancel}
              onChange={(e) => set(e.target.checked)}
            />{" "}
            Supplier cancelled the entire order
          </label>
        )}
        {!cancel && (
          <>
            <small>Enter zero to cancel an unreceived title. Keep at least one active title or use whole order cancellation.</small>
            {p.lines.map((l: any, i: number) => (
              <label key={l.skuId}>
                Revised total for {l.skuId} including {l.received} received
                <input
                  name={"q" + i}
                  type="number"
                  min={l.received} readOnly={l.quantity===0}
                  max={100000}
                  defaultValue={l.quantity}
                  required
                />
              </label>
            ))}
            <label>
              Revised arrival (IST)
              <input
                name="arrival"
                type="datetime-local"
                required
                defaultValue={new Date(Date.parse(p.expectedAt) + 19800000)
                  .toISOString()
                  .slice(0, 16)}
              />
            </label>
          </>
        )}
        <label>
          Supplier amendment reference
          <input name="reference" required />
        </label>
        <label>
          Amendment reason
          <input name="reason" minLength={3} required />
        </label>
        {alert}
        {saved && <p role="status">Amendment awaiting independent review.</p>}
        <button disabled={busy || saved}>Submit amendment</button>
      </form>
    </details>
  );
}
