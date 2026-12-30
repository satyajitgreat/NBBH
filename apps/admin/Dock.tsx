import { matchesBookScan } from "../../packages/sku";
import { resetVerification, requireExplicitAction } from "./explicitAction";
import {PrintLanguage} from "./PrintLanguage";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { call } from "../../packages/api-client";
import type { Submit } from "./dockSubmission";
import {
  allocate,
  type Bin,
  type Stack,
  type Supply,
} from "../../packages/sorting";
import { stamp, useTask } from "../../packages/ui/shared";
import { Scanner } from "./Scanner";
import { Shortages } from "./Shortages";
import { CartonIssues, type CartonIssue } from "./CartonIssues";
const QRCode = require("./qr/index.js");
type Carton = {
  id: string;
  loadId: string;
  carrier: string;
  lr: string;
  ordinal: number;
  cartons: number;
  eta: string;
  originalEta: string;
  etaVersion: number;
  etaReason: string | null;
  etaActor: string | null;
  mode: string;
  purchaseId: string;
  reference: string;
  checked: string | null;
  receipt: string | null;
  exceptions: { description: string; quantity: number }[];
  lines: { skuId: string; quantity: number; staged: number }[];
};
type Order = {
  id: string;
  reference: string;
  publisher: string;
  version: number;
  lines: {
    skuId: string;
    title: string;
    barcode: string | null;
    remaining: number;
  }[];
};
type Desk = {
  issues: CartonIssue[];
  location: string;
  today: string;
  bins: (Bin & { version: number })[];
  stacks: (Stack & { version: number })[];
  supply: Supply[];
  recipes: { id: string; school: string; variant: string }[];
  orders: Order[];
  cartons: Carton[];
};
function Label({
  value,
  title,
  note,
}: {
  value: string;
  title: string;
  note: string;
}) {
  const qr = new QRCode(-1, 0);
  qr.addData(value);
  qr.make();
  const n = qr.getModuleCount();
  let d = "";
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      if (qr.isDark(i, j)) d += "M" + j + " " + i + "h1v1h-1z";
  return (
    <div className="dockLabel">
      <svg
        aria-label={value}
        role="img"
        width="116"
        height="116"
        viewBox={[-4, -4, n + 8, n + 8].join(" ")}
        shapeRendering="crispEdges"
      >
        <rect x="-4" y="-4" width={n + 8} height={n + 8} fill="white" />
        <path d={d} fill="black" />
      </svg>
      <div className="grow">
        <b>{title}</b>
        <div>{note}</div>
        <small>{value}</small>
      </div>
    </div>
  );
}
const field = (f: FormData, key: string) => String(f.get(key) ?? "").trim();
const ist = (value: string) => new Date(value + ":00+05:30").toISOString();
function Count({
  carton,
  order,
  submit,
  finish,
}: {
  carton: Carton;
  order: Order;
  submit: Submit;
  finish: () => void;
}) {
  const [code, set] = useState(""),
    [quantities, change] = useState<Record<string, number>>({});
  const found = order.lines.filter(
    (l) => code && (l.skuId === code || matchesBookScan(l.barcode, l.skuId, code)),
  );
  const chosen = found.length === 1 ? found[0] : null;
  const lines = order.lines
    .filter((x) => quantities[x.skuId] > 0)
    .map((x) => ({ skuId: x.skuId, quantity: quantities[x.skuId] }));
  return (
    <div className="box stack">
      <h2>
        Count carton {carton.ordinal} of {carton.cartons}
      </h2>
      <p>
        {carton.carrier} · LR {carton.lr} · {order.reference}
      </p>
      <p>
        Combine copies of the same edition. Scan one book from each stack, then
        enter the total usable copies.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!chosen) return;
          change({
            ...quantities,
            [chosen.skuId]: Number(new FormData(e.currentTarget).get("qty")),
          });
          set("");
        }}
      >
        <label>
          Book barcode or SKU
          <input
            list="dockSkus"
            value={code}
            onChange={(e) => set(e.target.value.trim())}
            required
          />
        </label>
        <datalist id="dockSkus">
          {order.lines.map((x) => (
            <option key={x.skuId} value={x.skuId}>
              {x.title}
            </option>
          ))}
        </datalist>
        <Scanner product label="Scan book" onCode={set} />
        {code && !chosen && (
          <p className="note">
            No unique match on this PO. Check the edition or set the stack
            aside.
          </p>
        )}
        {chosen && (
          <>
            <b>
              {chosen.title} · {chosen.skuId} · {chosen.remaining} outstanding
            </b>
            <label>
              Usable copies
              <input
                key={chosen.skuId}
                name="qty"
                type="number"
                min={1}
                max={chosen.remaining}
                defaultValue={quantities[chosen.skuId] || ""}
                required
              />
            </label>
            <button disabled={!chosen.remaining}>
              {quantities[chosen.skuId] ? "Replace count" : "Add stack"}
            </button>
          </>
        )}
      </form>
      {lines.map((x) => (
        <div className="row line" key={x.skuId}>
          <b>
            {x.skuId} × {x.quantity}
          </b>
          <button
            className="soft"
            onClick={() => change({ ...quantities, [x.skuId]: 0 })}
          >
            Remove
          </button>
        </div>
      ))}
      <form
        onChange={resetVerification}
        onKeyDown={requireExplicitAction}
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const description = field(f, "description"),
            quantity = Number(f.get("hold"));
          const exceptions =
            description || quantity ? [{ description, quantity }] : [];
          if (
            confirm(
              "Post " +
                lines.reduce((n, x) => n + x.quantity, 0) +
                " usable pieces and keep " +
                quantity +
                " aside? This closes the carton.",
            )
          )
            submit(
              "checkCarton",
              carton.id,
              order.version,
              { checked: true, lines, exceptions },
              finish,
            );
        }}
      >
        <label>
          Exceptions, if any
          <input
            minLength={3}
            maxLength={300}
            name="description"
            placeholder="e.g. 2 damaged BK2, 1 wrong edition"
          />
        </label>
        <label>
          Pieces kept aside
          <input
            name="hold"
            type="number"
            min={0}
            max={100000}
            defaultValue="0"
          />
        </label>
        <small>
          Enter both fields for a discrepancy. Isolate these pieces physically
          for review. They do not enter stock.
        </small>
        <label className="row">
          <input key={JSON.stringify(lines)} type="checkbox" required />I checked the carton, edition and
          counts.
        </label>
        <button disabled={!!code}>Confirm carton receipt</button>
        {code && (
          <small>Add the scanned stack or clear the book field first.</small>
        )}
      </form>
    </div>
  );
}
function BinScan() {
  const [label, set] = useState("");
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <label>
        Confirm physical bin
        <input
          ref={input}
          name="label"
          value={label}
          required
          onChange={(e) => set(e.target.value)}
          placeholder="Scan or enter bin code"
        />
      </label>
      <Scanner label="Scan bin label" onCode={(code) => {
        const verified = input.current?.form?.querySelector<HTMLInputElement>('input[type="checkbox"]');
        if (verified) verified.checked = false;
        set(code);
      }} />
    </>
  );
}
function Pieces({ n }: { n: number }) {
  return (
    <label>
      Copies
      <input
        type="number"
        name="qty"
        min={1}
        max={Math.min(n, 100000)}
        defaultValue={Math.min(n, 100000)}
        required
      />
    </label>
  );
}

export function Dock({
  user,
}: {
  user: { userId: string; role: string; locations: string[] };
}) {
  const admin = user.role === "ADMIN",
    worker = user.role === "WAREHOUSE";
  const [lang,setLang]=useState("en");
  const [sites, setSites] = useState<string[]>([]),
    [d, show] = useState<Desk>(),
    [page, go] = useState(admin ? "School bins" : "Deliveries");
  const { run, busy, alert } = useTask(),
    [message, notice] = useState(""),
    [scan, setScan] = useState(""),
    [filter, choose] = useState("");
  const pending = useRef({ key: "", sig: "" });
  async function refresh(site: string) {
    show(await call("dockDesk", { id: site }));
  }
  useEffect(() => {
    run(async () => {
      const list: string[] = admin
        ? (await call("stockDesk")).destinations
        : user.locations;
      setSites(list);
      if (list.length)
        await refresh(list.includes("warehouse") ? "warehouse" : list[0]);
    });
  }, []);
  const submit: Submit = (op, id, version, body, done) =>
    run(async () => {
      notice("");
      const sig = JSON.stringify([op, id, version, body]);
      if (pending.current.sig !== sig)
        pending.current = { key: crypto.randomUUID(), sig };
      const res = await call(op, {
        id,
        version,
        body,
        key: pending.current.key,
      }).catch(async (error) => {
        if (error.status === 412) await refresh(d!.location);
        if (error.code === "LOAD_COMPLETE") {
          await refresh(d!.location);
          throw Error(
            "All cartons on this waybill are checked. The arrival date is locked.",
          );
        }
        if (op === "updateCarrierEta" && error.code === "UNCHANGED")
          throw Error("The waybill already uses this arrival date and time.");
        if (error.code === "SHORTAGE_CHANGED")
          throw Error(
            "Stock, inbound quantities or pending drafts changed. Review the updated shortages before requesting more copies.",
          );
        if (error.code === "ARRIVAL_AFTER_PACK_DATE")
          throw Error(
            "These copies would arrive after a packing deadline. Check delivery dates or reduce the quantity.",
          );
        if (error.code === "ARRIVAL_IN_PAST")
          throw Error(
            "Choose an arrival in the future using Indian Standard Time.",
          );
        if (error.code === "WRONG_BIN")
          throw Error(
            "Wrong bin. Check the label and scan again. No copies moved.",
          );
        if (
          [
            "EXCESS_RECEIPT",
            "CHECK_PO_BALANCE",
            "REVIEW_ORDER",
            "USE_CARTON_RECEIPT",
          ].includes(error.code) &&
          ["reviewDockIssue", "proposeDockIssue"].includes(op)
        ) {
          await refresh(d!.location);
          throw Error(
            "Check the PO balance and any unchecked cartons before accepting a recount. No receipt was posted.",
          );
        }
        if (error.code === "EVIDENCE_ALREADY_USED")
          throw Error(
            "This report already uses that evidence. Check the reference.",
          );
        if (error.status === 412)
          throw Error(
            "The warehouse changed. Review the refreshed counts before confirming again.",
          );
        throw error;
      });
      notice(
        op === "updateCarrierEta"
          ? "Arrival updated. Check Shortages for the revised school forecast."
          : op === "proposeDockIssue"
            ? "Sent for independent review. Stock has not changed."
            : op === "reviewDockIssue"
              ? res.receipt
                ? "Accepted and posted · " + res.receipt
                : typeof body === "object" && body !== null && "approve" in body && body.approve === true
                  ? "Handback recorded. Stock has not changed."
                  : "Declined. Waiting for another check."
              : op === "draftShortagePurchase"
                ? "Draft " +
                  res.reference +
                  " saved. A different administrator must approve it in Stock control."
                : res.reference
                  ? "Receipt " + res.reference
                  : "Saved · " + res.id,
      );
      await refresh(d!.location);
      pending.current.sig = "";
      done?.();
    });
  const allocation = useMemo(
    () => d && allocate(d.bins, d.stacks, d.supply, d.today),
    [d],
  );
  if (!d || !allocation)
    return (
      <div>
        {alert}
        <p>
          {busy
            ? "Opening receiving desk…"
            : "No receiving location loaded. Check your assignment and reopen Carton sorting."}
        </p>
      </div>
    );
  const { routes, needs, surplus, coverage } = allocation;
  const loads = [...new Map(d.cartons.map((c) => [c.loadId, c])).values()];
  const selected = d.cartons.find((c) => c.id === scan);
  const order = d.orders.find((o) => o.id === selected?.purchaseId);
  const title = (id: string) => {
    const c = d.cartons.find((x) => x.id === id);
    return c
      ? c.carrier +
          " · LR " +
          c.lr +
          " · " +
          c.reference +
          " · carton " +
          c.ordinal
      : "Loose shelf stock";
  };
  const open = d.cartons.filter((c) => !c.checked).length;
  const issues = new Set(
    d.issues.filter((x) => x.remaining > 0).map((x) => x.carton),
  );
  const outstanding = d.orders.filter((o) => o.lines.some((l) => l.remaining));
  return (
    <fieldset className="stack dock" disabled={busy}>
      <style>{`
 .dock .dockLabel{display:flex;align-items:center;gap:10px;padding:10px;border:1px dashed #527769;border-radius:9px;break-inside:avoid}
 .dock .dockLabel b{font-size:20px}.dock .route{border-left:6px solid #d98b14}
 .dock .big{font:700 34px/1.1 Georgia,serif}.dock .labels{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(310px,100%),1fr));gap:12px}
 .dock .metrics{display:grid;gap:8px;grid-template-columns:repeat(3,1fr)}
 .dock .metrics div{background:#e6f2ea;padding:12px;border-radius:10px}.dock .metrics b{display:block;font-size:24px}
 @media print{body:has(.dock .labels) main>*:not(:has(.labels)):not(.dock),.dock:has(.labels)>*:not(.labels){display:none!important}.dock .labels{grid-template-columns:1fr 1fr}.dockLabel{color:black}}
 `}</style>
      <div className="row">
        <h2>Carton sorting</h2>
        {admin ? (
          <label>
            Receiving site
            <select
              value={d.location}
              onChange={(e) => {
                const site = e.target.value;
                run(async () => {
                  await refresh(site);
                  notice("");
                  setScan("");
                  choose("");
                });
              }}
            >
              {sites.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        ) : (
          <b>{d.location}</b>
        )}
        <button className="soft" onClick={() => run(() => refresh(d.location))}>
          Refresh desk
        </button>
      </div>
      <div className="metrics">
        <div>
          <b>{open}</b>Unchecked cartons
        </div>
        <div>
          <b>{d.stacks.reduce((n, x) => n + x.units, 0)}</b>Pieces at dock
        </div>
        <div>
          <b>{issues.size}</b>
          {issues.size === 1 ? "Carton" : "Cartons"} to review
        </div>
      </div>
      <div className="actions">
        {[
          "Deliveries",
          "Carton exceptions",
          "Sort stacks",
          "School bins",
          "Shortages",
          "Labels",
        ].map((x) => (
          <button
            key={x}
            aria-pressed={page === x}
            className={page === x ? "" : "light"}
            onClick={() => go(x)}
          >
            {x}
          </button>
        ))}
      </div>
      {alert}
      {message && <small role="status">{message}</small>}
      {page === "Deliveries" && (
        <>
          {(admin || worker) && (
            <details key={d.location} className="box" open={!loads.length}>
              <summary>Register a publisher dispatch</summary>
              {!outstanding.length ? (
                <p>
                  Approve a purchase order for {d.location} in Stock control
                  first.
                </p>
              ) : (
                <form onKeyDown={requireExplicitAction}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget,
                      f = new FormData(form),
                      o = outstanding.find((x) => x.id === f.get("po"))!;
                    submit(
                      "addLoad",
                      o.id,
                      o.version,
                      {
                        carrier: field(f, "carrier"),
                        lr: field(f, "lr"),
                        mode: f.get("mode"),
                        eta: ist(field(f, "eta")),
                        cartons: Number(f.get("cartons")),
                      },
                      () => form.reset(),
                    );
                  }}
                >
                  <label>
                    Approved purchase order
                    <select name="po" required defaultValue="">
                      <option value="">Choose purchase order</option>
                      {outstanding.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.reference} · {o.publisher}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Transporter
                    <input
                      name="carrier"
                      placeholder="Eastern Carrier"
                      maxLength={90}
                      required
                    />
                  </label>
                  <label>
                    LR or consignment number
                    <input name="lr" maxLength={80} required />
                  </label>
                  <label>
                    Handover
                    <select name="mode">
                      <option value="PICKUP">Collect at depot</option>
                      <option value="DELIVERY">Warehouse delivery</option>
                    </select>
                  </label>
                  <label>
                    Expected arrival · IST
                    <input type="datetime-local" name="eta" required />
                  </label>
                  <label>
                    Cartons for this PO
                    <input
                      type="number"
                      name="cartons"
                      min={1}
                      max={500}
                      required
                    />
                  </label>
                  <button>Register and create carton labels</button>
                </form>
              )}
            </details>
          )}
          {worker && (
            <div className="box stack">
              <label>
                Carton ID
                <input
                  value={scan}
                  onChange={(e) => setScan(e.target.value.trim())}
                  placeholder="Scan label or choose below"
                />
              </label>
              <Scanner label="Scan carton" onCode={setScan} />
              {scan && !selected && (
                <p className="note">Unknown carton at this site.</p>
              )}
              {selected?.checked && <p>Already checked · {selected.receipt}</p>}
            </div>
          )}
          {worker && selected && !selected.checked && order && (
            <Count
              key={selected.id + order.version}
              carton={selected}
              order={order}
              submit={submit}
              finish={() => {
                choose(selected.id);
                setScan("");
                go("Sort stacks");
              }}
            />
          )}
          {!loads.length && <p>No dispatches registered here.</p>}
          {loads.map((h) => {
            const cart = d.cartons.filter((c) => c.loadId === h.loadId),
              left = cart.filter((c) => !c.checked).length;
            return (
              <div key={h.loadId} className="box stack">
                <div className="row">
                  <h3>
                    {h.carrier} · LR {h.lr}
                  </h3>
                  <span className="status">
                    {h.cartons - left} / {h.cartons} checked
                  </span>
                </div>
                <p>
                  {h.reference} ·{" "}
                  {h.mode === "PICKUP"
                    ? "Collect at depot"
                    : "Warehouse delivery"}{" "}
                  · {stamp(h.eta)}
                </p>
                {left > 0 && Date.parse(h.eta) < Date.now() && (
                  <p className="note">Follow up on {left} unchecked cartons.</p>
                )}
                {h.etaVersion > 1 && (
                  <small>
                    First estimate · {stamp(h.originalEta)} · Updated by{" "}
                    {h.etaActor} · {h.etaReason}
                  </small>
                )}
                {left > 0 && (admin || worker) && (
                  <details key={h.etaVersion}>
                    <summary>Update carrier arrival</summary>
                    <form onKeyDown={requireExplicitAction}
                      className="stack"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const f = new FormData(e.currentTarget);
                        submit("updateCarrierEta", h.loadId, h.etaVersion, {
                          eta: ist(field(f, "eta")),
                          reason: field(f, "reason"),
                        });
                      }}
                    >
                      <p>
                        Confirm this estimate with the carrier. Until the
                        cartons are checked, the forecast uses the later of the
                        PO date and the latest pending carrier arrival for this
                        order.
                      </p>
                      <label>
                        Revised arrival · IST
                        <input name="eta" type="datetime-local" required />
                      </label>
                      <label>
                        Source of update and reason
                        <input
                          name="reason"
                          required
                          minLength={3}
                          maxLength={300}
                        />
                      </label>
                      <button>Save revised arrival</button>
                    </form>
                  </details>
                )}
                <div className="actions">
                  {cart.map((c) => (
                    <button
                      key={c.id}
                      disabled={!!c.checked || !worker}
                      className={scan === c.id ? "" : "soft"}
                      onClick={() => setScan(c.id)}
                    >
                      {c.checked ? "✓ " : ""}Carton {c.ordinal}
                    </button>
                  ))}
                </div>
                {cart.some((x) => x.checked) && (
                  <details>
                    <summary>Check counts and exceptions</summary>
                    {cart
                      .filter((c) => c.checked)
                      .map((c) => (
                        <div className="line" key={c.id}>
                          <b>
                            Carton {c.ordinal} · {stamp(c.checked!)}
                          </b>
                          <p>
                            {c.lines
                              .map(
                                (l) =>
                                  l.skuId +
                                  " × " +
                                  l.quantity +
                                  " (" +
                                  l.staged +
                                  " staged)",
                              )
                              .join(", ")}
                          </p>
                          {c.exceptions.map((x, i) => {
                            const left =
                              d.issues.find(
                                (r) => r.carton === c.id && r.lineNo === i + 1,
                              )?.remaining ?? x.quantity;
                            return (
                              <p key={i} className={left ? "note" : ""}>
                                {x.quantity} set aside · {x.description} ·{" "}
                                {left ? left + " open" : "Resolved"}
                              </p>
                            );
                          })}
                          {issues.has(c.id) && (
                            <button
                              className="soft"
                              onClick={() => go("Carton exceptions")}
                            >
                              Review carton exceptions
                            </button>
                          )}
                          <small>{c.receipt}</small>
                        </div>
                      ))}
                  </details>
                )}
              </div>
            );
          })}
        </>
      )}
      {page === "Sort stacks" && (
        <>
          <div className="box stack">
            <label>
              Sort from
              <select value={filter} onChange={(e) => choose(e.target.value)}>
                <option value="">All sources</option>
                {[
                  ...new Set(
                    d.stacks
                      .map((s) => s.carton)
                      .concat(filter ? [filter] : []),
                  ),
                ].map((id) => (
                  <option key={id} value={id}>
                    {title(id)}
                  </option>
                ))}
              </select>
            </label>
            <small>
              Earliest packing deadline first. Check the printed edition before
              moving any books.
            </small>
            {filter && (
              <button className="soft" onClick={() => choose("")}>
                Show all stacks
              </button>
            )}
          </div>
          {!routes.some((t) => !filter || filter === t.carton) && (
            <p>
              No matching moves. Check surplus, loose stock and school bin
              targets.
            </p>
          )}
          {routes
            .filter((t) => !filter || filter === t.carton)
            .map((t) => {
              const bin = d.bins.find((x) => x.id === t.bin)!;
              return (
                <div
                  key={JSON.stringify([t.carton, t.bin, t.skuId, bin.version, t.units])}
                  className="box route stack"
                >
                  <small>{title(t.carton)}</small>
                  <h3>
                    {t.title} · {t.skuId} {t.edition}
                  </h3>
                  <div className="row total">
                    <span className="big">{t.units} copies</span>
                    <span>→</span>
                    <span className="big">{t.label}</span>
                  </div>
                  <div>
                    <b>{t.school}</b>
                    <p>
                      {t.variant} · Due {t.due}
                    </p>
                  </div>
                  {worker && (
                    <form onChange={resetVerification} onKeyDown={requireExplicitAction}
                      onSubmit={(e) => {
                        e.preventDefault();
                        const f = new FormData(e.currentTarget);
                        submit("routeStock", t.bin, bin.version, {
                          label: field(f, "label"),
                          quantity: Number(f.get("qty")),
                          skuId: t.skuId,
                          carton: t.carton || null,
                          checked: true,
                        });
                      }}
                    >
                      <Pieces n={t.units} />
                      <BinScan />
                      <label className="row">
                        <input type="checkbox" required />
                        Edition and physical count match
                      </label>
                      <button>Confirm placement</button>
                    </form>
                  )}
                </div>
              );
            })}
          {surplus
            .filter((t) => !filter || filter === t.carton)
            .map((t) => (
              <div key={JSON.stringify([t.carton, t.skuId, t.units, d.stacks.find(x => x.carton === t.carton && x.skuId === t.skuId)?.version])} className="box stack">
                <b>
                  General shelf · {t.units} × {t.skuId}
                </b>
                <p>
                  {title(t.carton)} · No remaining bin demand for these copies.
                </p>
                {worker && (
                  <form onChange={resetVerification} onKeyDown={requireExplicitAction}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget),
                        x = d.stacks.find(
                          (x) => x.carton === t.carton && x.skuId === t.skuId,
                        )!;
                      submit("shelfStock", t.carton, x.version, {
                        skuId: t.skuId,
                        quantity: Number(f.get("qty")),
                        reason: field(f, "reason"),
                        checked: true,
                      });
                    }}
                  >
                    <Pieces n={t.units} />
                    <label>
                      Shelf reference or reason
                      <input name="reason" minLength={3} required />
                    </label>
                    <label className="row">
                      <input type="checkbox" required />I verified the shelf and count
                    </label>
                    <button>Confirm shelved</button>
                  </form>
                )}
              </div>
            ))}
        </>
      )}
      {page === "School bins" && (
        <>
          {admin && (
            <details key={d.location} className="box" open={!d.bins.length}>
              <summary>Assign a school bin</summary>
              <p>
                Plan only additional sets to prepare here after checking
                existing packed stock and commitments. One bin per published
                booklist at this site.
              </p>
              <form onKeyDown={requireExplicitAction}
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget,
                    f = new FormData(form);
                  submit(
                    "addBin",
                    d.location,
                    undefined,
                    {
                      recipeId: f.get("recipe"),
                      label: field(f, "label"),
                      sets: Number(f.get("sets")),
                      due: f.get("due"),
                    },
                    () => form.reset(),
                  );
                }}
              >
                <label>
                  Published booklist
                  <select name="recipe" required defaultValue="">
                    <option value="">Choose booklist</option>
                    {d.recipes
                      .filter((r) => !d.bins.some((x) => x.recipeId === r.id))
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.school} · {r.variant} · {r.id}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Bin label
                  <input
                    name="label"
                    placeholder="A-05-H"
                    pattern="[A-Za-z0-9\-]{1,16}"
                    required
                  />
                </label>
                <label>
                  Additional sets
                  <input
                    type="number"
                    name="sets"
                    min={1}
                    max={10000}
                    required
                  />
                </label>
                <label>
                  Pack by
                  <input type="date" name="due" required />
                </label>
                <button>Assign bin</button>
              </form>
            </details>
          )}
          {!d.bins.length && (
            <p>
              Ask an administrator to assign a bin for each school booklist.
            </p>
          )}
          {d.bins.map((b) => (
            <div key={JSON.stringify([b.id, b.version, b.active])} className="box stack">
              <div className="row">
                <h2>
                  {b.label} · {b.school}
                </h2>
                <span className="status">
                  {Math.min(
                    ...b.items.map((i) => Math.floor(i.placed / i.quantity)),
                  )}{" "}
                  complete sets in bin
                </span>
              </div>
              <p>
                {b.variant} · Target {b.sets} · Due {b.due}
              </p>
              {!b.active && (
                <p className="note">
                  Booklist replaced or school inactive. Return staged copies to
                  the shelf for review.
                </p>
              )}
              {b.items.map((i) => (
                <div key={i.skuId} className="line">
                  <b>
                    {i.title} · {i.skuId} {i.edition}
                  </b>
                  <p>
                    {i.placed} in bin · {i.sent} sent ·{" "}
                    {b.sets * i.quantity - i.placed - i.sent} missing
                  </p>
                  {worker && i.placed > 0 && (
                    <details>
                      <summary>Send to school or release to shelf</summary>
                      <form onChange={resetVerification} onKeyDown={requireExplicitAction}
                        onSubmit={(e) => {
                          e.preventDefault();
                          const f = new FormData(e.currentTarget),
                            send = field(f, "action") === "send";
                          if (
                            send &&
                            (!field(f, "eta") || !field(f, "reference"))
                          ) {
                            notice(
                              "Enter both the transfer reference and estimated arrival.",
                            );
                            return;
                          }
                          if (!send && field(f, "reason").length < 3) {
                            notice(
                              "Enter a reason for releasing the copies to the shelf.",
                            );
                            return;
                          }
                          submit(
                            send ? "sendBin" : "releaseBin",
                            b.id,
                            b.version,
                            {
                              skuId: i.skuId,
                              label: field(f, "label"),
                              quantity: Number(f.get("qty")),
                              checked: true,
                              ...(send
                                ? {
                                    reference: field(f, "reference"),
                                    expectedAt: ist(field(f, "eta")),
                                  }
                                : { reason: field(f, "reason") }),
                            },
                          );
                        }}
                      >
                        <Pieces n={i.placed} />
                        <BinScan />
                        <label>
                          Movement
                          <select name="action">
                            {b.active && (
                              <option value="send">
                                Dispatch to {b.school}
                              </option>
                            )}
                            <option value="release">
                              Release to local shelf
                            </option>
                          </select>
                        </label>
                        <label>
                          Transfer reference for dispatch
                          <input name="reference" />
                        </label>
                        <label>
                          Arrival for dispatch · IST
                          <input type="datetime-local" name="eta" />
                        </label>
                        <label>
                          Reason for shelf release
                          <input name="reason" />
                        </label>
                        <label className="row">
                          <input type="checkbox" required />I verified the
                          physical movement
                        </label>
                        <button>Confirm movement</button>
                      </form>
                    </details>
                  )}
                </div>
              ))}
            </div>
          ))}
        </>
      )}
      {page === "Carton exceptions" && (
        <CartonIssues
          key={d.location}
          items={d.issues}
          user={user}
          submit={submit}
        />
      )}
      {page === "Shortages" && (
        <Shortages
          key={d.location}
          coverage={coverage}
          needs={needs}
          location={d.location}
          today={d.today}
          submit={
            admin
              ? (body) =>
                  submit("draftShortagePurchase", d.location, undefined, body)
              : undefined
          }
        />
      )}
      {page === "Labels" && (
        <>
          <PrintLanguage value={lang} onChange={setLang}/>
          <button onClick={() => window.print()}>
            Print bin and carton labels
          </button>
          <div className="labels" lang={lang}>
            {d.bins
              .filter((b) => b.active)
              .map((b) => (
                <Label
                  key={b.id}
                  value={b.label}
                  title={b.label + " · " + b.school}
                  note={b.variant}
                />
              ))}
            {d.cartons
              .filter((c) => !c.checked)
              .map((c) => (
                <Label
                  key={c.id}
                  value={c.id}
                  title={(lang==="hi"?"कार्टन ":lang==="bn"?"কার্টন ":"Carton ") + c.ordinal + " / " + c.cartons}
                  note={c.carrier + " · LR " + c.lr + " · " + c.reference}
                />
              ))}
          </div>
        </>
      )}
    </fieldset>
  );
}
