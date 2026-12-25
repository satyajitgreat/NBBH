import React, { useEffect, useRef, useState } from "react";
import type { ReturnTask as Task } from "../../packages/contracts/returns";
import { call } from "../../packages/api-client";
import { money, stamp, useTask } from "../../packages/ui/shared";
import { Scanner } from "./Scanner";
import { csvCell } from "./SchoolRecords";
type User = { role: string; userId: string; locations: string[] };
type Action =
  | "searchReturn"
  | "inspectReturn"
  | "proposeReturnLoss"
  | "reviewReturnLoss"
  | "decideInspection";
type Save = (
  op: Action,
  row: { id: string; version: number },
  body: Record<string, unknown>,
) => void;
const sum = (
  items: Task[],
  key:
    | "pending"
    | "remaining"
    | "damaged"
    | "lost"
    | "restocked"
    | "publisher"
    | "quantity",
) => items.reduce((s, t) => s + t[key], 0);
const pending = (t: Task) => t.remaining + t.pending;
const label = (t: Task) => (t.pool === "shortage" ? "Missing" : "Quarantine");
function exportRows(items: Task[]) {
  const rows = [
    [
      "Return",
      "Dispatch",
      "Station",
      "School",
      "Class sent",
      "SKU",
      "Title",
      "Edition",
      "Pool",
      "Listed",
      "School count",
      "Warehouse count",
      "Assigned",
      "Remaining",
      "In inspection",
      "Restocked",
      "Damage",
      "Loss",
      "Publisher",
      "Search history",
      "Inspections",
      "Loss decisions",
      "Write-off paise",
    ],
  ];
  for (const t of items) {
    const cost = [
      ...t.inspections.filter((i) => i.state === "WRITTEN_OFF"),
      ...t.losses.filter((l) => l.approved),
    ].map((i) => i.valuePaise);
    rows.push(
      [
        t.returnRef,
        t.dispatch,
        t.origin,
        t.school,
        t.grade,
        t.skuId,
        t.title,
        t.edition,
        t.pool,
        t.expected,
        t.observed ?? "",
        t.counted,
        t.quantity,
        t.remaining,
        t.pending,
        t.restocked,
        t.damaged,
        t.lost,
        t.publisher,
        t.searches
          .map((h) => [h.created, h.actor, h.place, h.reason].join(" · "))
          .join(" | "),
        t.inspections
          .map((i) =>
            [
              i.reference,
              i.created,
              i.actor,
              i.quantity,
              i.condition,
              i.reason,
              i.state,
              i.reviewer,
              i.decision,
              i.decided,
            ].join(" · "),
          )
          .join(" | "),
        t.losses
          .map((l) =>
            [
              l.id,
              l.created,
              l.actor,
              l.quantity,
              l.reason,
              l.approved === null
                ? "Pending"
                : l.approved
                  ? "Approved"
                  : "Declined",
              l.reviewer,
              l.decision,
              l.decided,
            ].join(" · "),
          )
          .join(" | "),
        cost.some((n) => n === null)
          ? ""
          : cost.reduce<number>((s, n) => s + (n ?? 0), 0),
      ].map(String),
    );
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(
      ["\ufeff" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n")],
      { type: "text/csv;charset=utf-8" },
    ),
  );
  a.download = "NBBH-return-inspection.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
const reason = (title: string) => (
  <label>
    {title}
    <input
      name="reason"
      minLength={3}
      maxLength={300}
      required
      pattern=".*\S.*"
    />
  </label>
);
const check = (title: string) => (
  <label className="row">
    <input type="checkbox" required />
    {title}
  </label>
);
const units = (t: Task) => (
  <label>
    Copies
    <input
      type="number"
      name="quantity"
      defaultValue={1}
      min={1}
      max={t.remaining}
      required
    />
  </label>
);
function Warehouse({ task: t, save }: { task: Task; save: Save }) {
  const [barcode, setCode] = useState("");
  const missing = t.pool === "shortage";
  if (!t.remaining) return null;
  if (t.proposed)
    return (
      <p className="note">
        A loss request is awaiting independent review. If a copy turns up, ask
        the reviewer to decline the request first.
      </p>
    );
  return (
    <>
      {missing && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            save("searchReturn", t, {
              place: f.get("place"),
              reason: f.get("reason"),
              checked: true,
            });
          }}
        >
          <h3>Investigate shortage</h3>
          <p>
            Compare the three counts above. Recount loose stock and check the
            packing tray, dispatch area and return parcel. A title barcode alone
            cannot identify an individual copy.
          </p>
          <label>
            Location searched
            <input
              name="place"
              required
              maxLength={100}
              placeholder="Station, bin or parcel"
            />
          </label>
          {reason("Search findings and evidence reference")}
          {check("I compared the counts and checked the physical location.")}
          <button>Record search</button>
        </form>
      )}
      {(!missing || t.searches.length > 0) && (
        <>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              save("inspectReturn", t, {
                quantity: Number(f.get("quantity")),
                barcode,
                condition: f.get("condition"),
                reason: f.get("reason"),
                checked: true,
              });
            }}
          >
            <h3>
              {missing
                ? "Inspect recovered copies"
                : "Inspect quarantined copies"}
            </h3>
            <p>
              Group only copies with the same condition. Keep them separate
              until approved.
            </p>
            <Scanner
              product
              label="Scan book barcode"
              onCode={setCode}
              onStart={() => setCode("")}
            />
            <label>
              {t.hasBarcode ? "Book barcode" : "SKU (no barcode registered)"}
              <input
                autoComplete="off"
                maxLength={150}
                required
                value={barcode}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
            {units(t)}
            <label>
              Condition
              <select name="condition" required defaultValue="">
                <option value="">Choose after inspection</option>
                <option value="GOOD">Saleable</option>
                <option value="DAMAGED">Damaged</option>
              </select>
            </label>
            {reason(
              missing
                ? "Recovery evidence and condition"
                : "Binding, edition and page checks",
            )}
            {check(
              "I have these copies and checked the edition, binding and pages.",
            )}
            <button>
              {missing
                ? "Recover and send for review"
                : "Send for independent review"}
            </button>
          </form>
          {missing && (
            <details>
              <summary>Still missing after search</summary>
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  save("proposeReturnLoss", t, {
                    reason: f.get("reason"),
                    quantity: Number(f.get("quantity")),
                    checked: true,
                  });
                }}
              >
                <p>
                  Leave the investigation open to continue searching. Only an
                  approved loss will reduce inventory.
                </p>
                {units(t)}
                {reason("Why the shortage cannot be recovered")}
                {check(
                  "The search is complete and these copies remain missing.",
                )}
                <button>Request loss review</button>
              </form>
            </details>
          )}
        </>
      )}
    </>
  );
}
function Findings({
  task: t,
  save,
  user,
}: {
  task: Task;
  save: Save;
  user: User;
}) {
  const admin = user.role === "ADMIN";
  return (
    <>
      {t.searches.map((x) => (
        <div className="sf-highlight" key={x.id}>
          <b>Search · {x.place}</b>
          <p>{x.reason}</p>
          <small>
            {stamp(x.created)} · {x.actor}
          </small>
        </div>
      ))}
      {t.inspections.map((i) => (
        <div className="sf-highlight stack" key={i.id}>
          <b>
            {i.quantity} × {t.title} · {i.state.replaceAll("_", " ")}
          </b>
          <small>
            {i.reference} · {stamp(i.created)} · {i.actor}
          </small>
          <p>
            {i.condition === "GOOD" ? "Saleable" : "Damaged"} · {i.reason}
          </p>
          {i.valuePaise !== null && <p>Recorded cost {money(i.valuePaise)}</p>}
          {i.decision && (
            <p>
              {i.reviewer} · {i.decision} · {stamp(i.decided!)}
            </p>
          )}
          {admin && i.state === "INSPECTION" && i.actor !== user.userId && (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                save("decideInspection", i, {
                  outcome: i.condition === "GOOD" ? "RESTOCK" : "WRITE_OFF",
                  reason: new FormData(e.currentTarget).get("reason"),
                });
              }}
            >
              {reason("Independent review notes")}
              {check(
                i.condition === "GOOD"
                  ? "I verified the copies and approve release to the originating station."
                  : "I verified the damage and approve the inventory write-off.",
              )}
              <button>
                {i.condition === "GOOD"
                  ? "Restore saleable copies"
                  : "Write off damaged copies"}
              </button>
              <small>
                For a matched publisher return, use Stock control → Damage and
                publisher returns.
              </small>
            </form>
          )}
        </div>
      ))}
      {t.losses.map((l) => (
        <div className="sf-highlight stack" key={l.id}>
          <b>
            Missing copies · {l.quantity} ·{" "}
            {l.approved === null
              ? "Awaiting review"
              : l.approved
                ? "Loss approved"
                : "Request declined"}
          </b>
          <p>
            {l.actor} · {stamp(l.created)} · {l.reason}
          </p>
          {l.valuePaise !== null && <p>Inventory cost {money(l.valuePaise)}</p>}
          {l.decision && (
            <p>
              {l.reviewer} · {l.decision} · {stamp(l.decided!)}
            </p>
          )}
          {admin && l.approved === null && l.actor !== user.userId && (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                save("reviewReturnLoss", t, {
                  loss: l.id,
                  reason: f.get("reason"),
                  approved: f.get("result") === "approve",
                  checked: true,
                });
              }}
            >
              <label>
                Loss decision
                <select required name="result" defaultValue="">
                  <option value="">Select a decision</option>
                  <option value="decline">Decline and resume search</option>
                  <option value="approve">
                    Approve loss at inventory cost
                  </option>
                </select>
              </label>
              {reason("Decision notes")}
              {check(
                "I reviewed the count evidence, search and financial impact.",
              )}
              <button>Record loss decision</button>
            </form>
          )}
        </div>
      ))}
    </>
  );
}

export function ReturnInspection({
  user,
  initial,
}: {
  user: User;
  initial: string;
}) {
  const [data, set] = useState<{
      items: Task[];
      valuation: { inventory: number; ledger: number } | null;
    }>(),
    [scope, filter] = useState(initial),
    [query, search] = useState(""),
    [selected, pick] = useState(""),
    [status, choose] = useState("all"),
    [notice, say] = useState(""),
    [stale, disable] = useState(false);
  const { busy, run, alert, setError } = useTask(),
    top = useRef<HTMLDivElement>(null),
    intent = useRef({ command: "", key: "" });
  async function load() {
    try {
      set(await call("returnInventory"));
      disable(false);
    } catch (e) {
      disable(true);
      throw e;
    }
  }
  useEffect(() => {
    top.current?.scrollIntoView({ block: "start" });
    void run(load);
  }, []);
  const save: Save = (op, row, body) => {
    if (stale) return;
    void run(async () => {
      say("");
      const command = JSON.stringify([op, row.id, row.version, body]);
      if (intent.current.command !== command)
        intent.current = { command, key: crypto.randomUUID() };
      try {
        await call(op, {
          id: row.id,
          version: row.version,
          body,
          key: intent.current.key,
        });
      } catch (e: any) {
        if (e.status === 409 || e.status === 412) await load();
        if (e.code === "WRONG_BOOK")
          throw Error(
            "Book code does not match this title. Check the label and edition.",
          );
        if (e.code === "STALE_VERSION")
          throw Error(
            "Another operator updated this task. Review the new balance.",
          );
        throw e;
      }
      intent.current.command = "";
      say(
        {
          searchReturn:
            "Search recorded. Verify any recovered copy before release.",
          inspectReturn: "Copies isolated for independent review.",
          proposeReturnLoss: "Loss submitted. Stock remains held.",
          reviewReturnLoss: body.approved
            ? "Loss recorded at inventory cost."
            : "Request declined. Continue the search.",
          decideInspection:
            body.outcome === "RESTOCK"
              ? "Saleable stock restored."
              : "Damage posted at inventory cost.",
        }[op],
      );
      await load();
      top.current?.scrollIntoView({ block: "start" });
    });
  };
  const all = data?.items ?? [],
    items = all.filter(
      (x) =>
        (!scope || x.transferId === scope) &&
        (status === "all" ||
          (status === "open" && pending(x) > 0) ||
          (status === "review" && x.pending + x.proposed > 0) ||
          (status === "missing" && x.pool === "shortage") ||
          (status === "done" && !pending(x))) &&
        [
          x.returnRef,
          x.dispatch,
          x.school,
          x.skuId,
          x.title,
          x.origin,
          "Class " + x.grade,
          ...x.inspections.map((i) => i.reference),
        ]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    );
  const t = items.find((x) => x.id === selected) ?? items[0];
  const quarantined = items.filter((x) => x.pool === "quarantine"),
    missing = items.filter((x) => x.pool === "shortage");
  function reset() {
    pick("");
    say("");
    setError("");
  }
  const valuation = data?.valuation;
  const expense = items.reduce(
    (sum, x) =>
      sum +
      x.inspections.reduce(
        (a, i) => a + (i.state === "WRITTEN_OFF" ? (i.valuePaise ?? 0) : 0),
        0,
      ) +
      x.losses.reduce((a, l) => a + (l.approved ? (l.valuePaise ?? 0) : 0), 0),
    0,
  );
  return (
    <div className="sf stack" ref={top}>
      <div className="row">
        <div>
          <span className="tag">
            {user.role === "ADMIN"
              ? "All locations · Independent review"
              : user.locations[0] +
                (user.role === "MANAGER" ? " · Read only" : " · Warehouse")}
          </span>
          <h2>Return inspection</h2>
        </div>
        <button className="light" disabled={busy} onClick={() => run(load)}>
          Refresh balances
        </button>
        <button
          className="light"
          disabled={!items.length || stale || busy}
          onClick={() => exportRows(items)}
        >
          Export inspection CSV
        </button>
      </div>
      {alert}
      {stale && <p className="note">Refresh the queue before continuing.</p>}
      {notice && (
        <div role="status" className="sf-highlight">
          {notice}
        </div>
      )}
      {data && (
        <fieldset disabled={busy || stale} className="stack">
          <div className="row">
            <label>
              Find a return
              <input
                type="search"
                placeholder="School, title, SKU or reference"
                value={query}
                onChange={(e) => {
                  reset();
                  search(e.target.value);
                }}
              />
            </label>
            <label>
              Show tasks
              <select
                value={status}
                onChange={(e) => {
                  reset();
                  choose(e.target.value);
                }}
              >
                <option value="all">All tasks</option>
                <option value="open">Open tasks</option>
                <option value="missing">Shortage history</option>
                <option value="review">Awaiting review</option>
                <option value="done">Processed</option>
              </select>
            </label>
            {scope && (
              <button
                className="light"
                onClick={() => {
                  filter("");
                  reset();
                }}
              >
                Show all returns
              </button>
            )}
          </div>
          <div className="sf-metrics">
            {[
              ["Quarantined", sum(quarantined, "remaining")],
              ["Still missing", sum(missing, "remaining")],
              ["In inspection", sum(items, "pending")],
              ["Restocked", sum(items, "restocked")],
            ].map(([k, v]) => (
              <div key={k}>
                <span>{k}</span>
                <b>{v}</b>
              </div>
            ))}
          </div>
          <section className="sf-panel stack">
            <h3>Inventory reconciliation</h3>
            <p>
              {items.length} matching tasks · {sum(quarantined, "quantity")}{" "}
              originally quarantined · {sum(missing, "quantity")} originally
              missing ·{" "}
              {sum(missing, "quantity") -
                sum(missing, "remaining") -
                sum(missing, "lost")}{" "}
              recovered
            </p>
            <p>
              {sum(items, "damaged")} damaged · {sum(items, "lost")} confirmed
              lost · {sum(items, "publisher")} routed to publisher returns
              {valuation && " · Write-offs " + money(expense)}
            </p>
            {valuation && (
              <div
                className={
                  valuation.inventory === valuation.ledger
                    ? "sf-highlight"
                    : "note"
                }
              >
                <b>All locations</b> · Stock {money(valuation.inventory)} ·
                Ledger {money(valuation.ledger)} · Difference{" "}
                {money(valuation.inventory - valuation.ledger)}
              </div>
            )}
            {items.some((x) => x.held !== x.remaining) && (
              <p role="alert" className="note">
                Stock and assigned quantities disagree. Investigate before
                continuing.
              </p>
            )}
          </section>
          {!t ? (
            <p>No matching return tasks.</p>
          ) : (
            <>
              <label>
                Inspection task
                <select
                  value={t.id}
                  onChange={(e) => {
                    reset();
                    pick(e.target.value);
                  }}
                >
                  {items.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.returnRef} · {x.title} · {label(x)} ·{" "}
                      {pending(x) ? pending(x) + " open" : "Processed"}
                    </option>
                  ))}
                </select>
              </label>
              <article
                className="sf-panel stack"
                key={t.id + ":" + t.version + ":" + t.pending}
              >
                <span className="tag">
                  {t.school} · Class {t.grade} sent · {t.origin}
                </span>
                <h3>
                  {t.title} {t.edition} · {t.skuId}
                </h3>
                <small>
                  {t.dispatch} → {t.returnRef} · {stamp(t.returned)}
                </small>
                <p>
                  Dispatch list {t.expected} · School{" "}
                  {t.observed ?? "not counted"} · Warehouse return {t.counted}
                </p>
                <b>
                  {label(t)} · {t.remaining} of {t.quantity} remaining ·{" "}
                  {t.pending} in inspection
                </b>
                <Findings task={t} save={save} user={user} />
                {user.role === "WAREHOUSE" && t.held === t.remaining && (
                  <Warehouse task={t} save={save} />
                )}
                {t.remaining > 0 &&
                  !t.proposed &&
                  user.role !== "WAREHOUSE" && (
                    <p>Awaiting physical verification at {t.origin}.</p>
                  )}
              </article>
            </>
          )}
        </fieldset>
      )}
    </div>
  );
}
