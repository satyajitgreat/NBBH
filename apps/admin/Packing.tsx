import { requireExplicitAction } from "./explicitAction";
import { WorkOrders } from "./WorkOrders";
import { Scanner } from "./Scanner";
import { PrintLanguage } from "./PrintLanguage";
import React, { useEffect, useState, useRef } from "react";
import { call } from "../../packages/api-client/browser";
import { useDeskPosting } from "./useDeskPosting";
import { stamp } from "../../packages/ui/shared";
const QRCode = require("./qr/index.js");
function resetPackingChecks(e: React.FormEvent<HTMLFormElement>) {
  if (e.target instanceof HTMLInputElement && e.target.type === "checkbox") return;
  for (const check of e.currentTarget.querySelectorAll<HTMLInputElement>('input[type="checkbox"][required]'))
    check.checked = false;
}
function Label({ bag, lang }: { bag: any; lang: string }) {
  const qr = new QRCode(-1, 0);
  qr.addData(bag.id);
  qr.make();
  const size = qr.getModuleCount();
  let path = "";
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      if (qr.isDark(y, x)) path += "M" + x + " " + y + "h1v1h-1z";
  return (
    <div className="bag-label" lang={lang}>
      <svg
        aria-label={"Bag " + bag.id}
        role="img"
        width="150"
        height="150"
        viewBox={[-4, -4, size + 8, size + 8].join(" ")}
        shapeRendering="crispEdges"
      >
        <rect x="-4" y="-4" width={size + 8} height={size + 8} fill="white" />
        <path d={path} fill="black" />
      </svg>
      <b>{bag.id}</b>
      <small>
        {lang === "hi"
          ? "सामग्री सूची"
          : lang === "bn"
            ? "উপকরণ তালিকা"
            : "Recipe"}{" "}
        {bag.recipeId}
      </small>
      {bag.items.map((x: any) => (
        <span key={x.skuId}>
          {x.quantity} × {x.skuId} · {x.title} {x.edition}
        </span>
      ))}
    </div>
  );
}
export function Packing({ location, user }: { location: string; user: any }) {
  const [lang, setLang] = useState("en");
  const [lookup, enter] = useState(""),
    [incoming, arrivals] = useState<Record<string, string>>({});
  const [desk, set] = useState<any>(),
    [plan, update] = useState<Record<string, number>>({});
  const [labels, show] = useState<any[]>([]),
    [bag, inspect] = useState<any>(),
    [route, setRoute] = useState("");
  const {
    busy,
    run,
    submit: post,
    refresh,
    pending,
    locked,
    feedback,
  } = useDeskPosting("packing");
  const [notice, report] = useState("");
  const revision = useRef(0);
  async function load(selectedId?: string) {
    const sequence = ++revision.current;
    const [packing, transfers, openings, current] = await Promise.all([
      call("packingDesk"),
      call("bagTransfers"),
      call("sampleDesk"),
      selectedId
        ? call("packingHistory", { id: selectedId }).catch((error) => {
            if (error.status === 404) return null;
            throw error;
          })
        : undefined,
    ]);
    if (sequence !== revision.current) return;
    set({ ...packing, transfers, samples: openings.items });
    if (selectedId) {
      inspect(current ?? undefined);
      if (!current) {
        setRoute("");
        show([]);
        report(
          "This bag is no longer available here. Check the transfer register or scan the label again.",
        );
      } else {
        setRoute((previous) =>
          (current.destinations ?? transfers.destinations).includes(previous)
            ? previous
            : "",
        );
        show(
          !current.used && /^[a-f0-9-]{36}$/i.test(current.id) ? [current] : [],
        );
        report("");
      }
    }
  }
  const refreshBench = () => load(bag?.id);
  useEffect(() => {
    run(load);
  }, []);
  const plans = Object.entries(plan)
    .filter(([, n]) => n > 0)
    .map(([recipeId, quantity]) => ({ recipeId, quantity }));
  const need = new Map<string, number>();
  const recipes = new Set<string>();
  for (const r of desk?.recipes ?? []) {
    recipes.add(r.id);
    if (plan[r.id])
      for (const x of r.detail.items)
        need.set(x.skuId, (need.get(x.skuId) ?? 0) + x.quantity * plan[r.id]);
  }
  const unavailable = plans.filter((x) => !recipes.has(x.recipeId));
  const total = plans.reduce((s, x) => s + x.quantity, 0);
  const stock = new Map<string, number>(
    (desk?.stock ?? []).map((row: any) => [row.sku, row.free]),
  );
  const shortages = [...need].filter(([sku, n]) => n > (stock.get(sku) ?? 0));
  const tasks = (desk?.samples ?? []).filter(
    (x: any) => bag && x.members.includes(bag.id),
  );
  const awaiting = tasks.some((x: any) =>
    ["PENDING", "INVESTIGATE"].includes(x.state),
  );
  const dispatch = tasks.find(
    (x: any) => x.stage === "DISPATCH" && x.state === "PASSED",
  );
  const sites: string[] =
    bag?.destinations ?? desk?.transfers.destinations ?? [];
  const destinations = dispatch
    ? sites.filter((site) => site === dispatch.destination)
    : sites;
  const validUntil = dispatch?.recorded
    ? Date.parse(dispatch.recorded) + 86400000
    : 0;
  // Match the lifetime enforced by the service, also when this page stays open.
  const [, tick] = useState(0);
  useEffect(() => {
    const remaining = validUntil - Date.now();
    if (!(remaining > 0)) return;
    const timeout = setTimeout(() => tick((v) => v + 1), remaining + 1);
    return () => clearTimeout(timeout);
  }, [validUntil]);
  const expired = !!dispatch && !(validUntil > Date.now());
  const otherRequester = dispatch && dispatch.requester !== user.userId;
  const selected = dispatch?.destination ?? route;

  function changeBag(value: string) {
    ++revision.current;
    inspect(undefined);
    show([]);
    setRoute("");
    enter(value);
    report("");
  }

  function transfer(e: React.FormEvent<HTMLFormElement>, shipment?: any) {
    e.preventDefault();
    const form = e.currentTarget;
    post(() => {
      const fields = new FormData(form);
      if (!shipment) {
        if (!bag || !destinations.includes(selected))
          throw Error("Choose an available receiving point.");
        if (!dispatch) {
          return {
            op: "requestOpening",
            body: { bagId: bag.id, destination: selected },
            saved: () => setRoute(""),
            read: refreshBench,
            rejected: refreshBench,
          };
        }
        if (otherRequester || !(validUntil > Date.now()))
          throw Error("Refresh the dispatch check before sending this bag.");
      }
      const body = {
        seal: String(fields.get("seal")).trim(),
        reference: String(fields.get("reference")).trim(),
        checked: true,
        ...(shipment
          ? {
              bagId: String(fields.get("scan")).trim(),
              ...(shipment.replacement
                ? { contentsChecked: fields.has("counted") }
                : {}),
            }
          : {
              bagId: bag.id,
              destination: selected,
              expectedAt: new Date(
                fields.get("arrival") + ":00+05:30",
              ).toISOString(),
            }),
      };
      if (
        !confirm(
          shipment
            ? "Confirm physical receipt of this intact bag?"
            : "Dispatch this bag and remove it from available stock?",
        )
      )
        return;
      return {
        op: shipment ? "receiveBag" : "sendBag",
        id: shipment?.id,
        body,
        saved() {
          form.reset();
          if (shipment) arrivals((prev) => ({ ...prev, [shipment.id]: "" }));
          changeBag("");
        },
        read: () => load(),
        rejected: refreshBench,
      };
    });
  }

  function submit(e: React.FormEvent<HTMLFormElement>, prior?: any) {
    e.preventDefault();
    const form = e.currentTarget;
    post(() => {
      if (!prior && unavailable.length)
        throw Error("Remove unavailable booklists before packing.");
      const fields = new FormData(form);
      const body = {
        checked: true,
        reason: fields.get("reason"),
        ...(prior ? { recipeId: fields.get("recipeId") || null } : { plans }),
      };
      if (
        !confirm(
          prior
            ? "Retire this bag ID and return its contents for the selected action?"
            : "Seal " + total + " bags and assign new labels?",
        )
      )
        return;
      return {
        op: prior ? "breakBag" : "bulkPack",
        id: prior?.id,
        body,
        saved(result) {
          form.reset();
          changeBag("");
          show(result.items);
          update({});
        },
        read: () => load(),
        rejected: refreshBench,
      };
    });
  }
  return (
    <fieldset className="stack" disabled={busy}>
      <h2>Packing bench</h2>
      {feedback}
      {notice && (
        <p role="alert" className="error">
          {notice}
        </p>
      )}
      <button
        type="button"
        className="light"
        disabled={pending}
        onClick={() => refresh(refreshBench)}
      >
        Refresh stock
      </button>
      <fieldset disabled={locked} className="stack">
        {desk && (
          <WorkOrders
            pack
            user={user.userId}
            recipes={desk.recipes}
            labels={(items) => {
              changeBag("");
              show(items);
            }}
            submit={post}
            reload={() => load()}
          />
        )}
        <style>{`
      .bag-label{border:1px dashed #678;padding:10px;display:grid;justify-items:center;overflow-wrap:anywhere;break-inside:avoid;color:black;background:white;font-size:12px}
      .label-sheet{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:8px}
      @media print{body:has(.label-sheet) *{visibility:hidden}body:has(.label-sheet) .label-sheet,body:has(.label-sheet) .label-sheet *{visibility:visible} .label-sheet{position:absolute;left:0;top:0;width:100%;grid-template-columns:1fr 1fr}}
    `}</style>
        {!!labels.length && (
          <>
            <PrintLanguage value={lang} onChange={setLang} />
            <button onClick={() => window.print()}>Print bag labels</button>
            <div className="label-sheet">
              {labels.map((x) => (
                <Label key={x.id} bag={x} lang={lang} />
              ))}
            </div>
          </>
        )}
        <form
          className="box stack"
          onSubmit={(e) => {
            e.preventDefault();
            const id = String(new FormData(e.currentTarget).get("bag")).trim();
            changeBag(id);
            run(async () => {
              if (!id) throw Error("Scan or enter a bag ID.");
              await load(id);
            });
          }}
        >
          <Scanner
            label="Scan packing label"
            onStart={() => changeBag("")}
            onCode={changeBag}
          />
          <label>
            Scan or enter bag ID
            <input
              name="bag"
              value={lookup}
              onChange={(e) => changeBag(e.target.value)}
              required
            />
          </label>
          <button>Check bag</button>
        </form>
        {bag && (
          <div className="box stack">
            <b>
              {bag.id} · {bag.used ? "Retired" : "Sealed"}
            </b>
            {bag.items.map((x: any) => (
              <span key={x.skuId}>
                {x.skuId} · {x.title} × {x.quantity} {x.edition}
              </span>
            ))}
            {bag.events.map((x: any) => (
              <p key={x.action}>
                {stamp(x.created)} · {x.actor} · {x.action} · {x.reason}{" "}
                {x.replacement}
              </p>
            ))}
            {tasks.map((x: any) => (
              <p key={x.id}>
                Sample opening ·{" "}
                {x.stage === "PACK"
                  ? "packed batch"
                  : "dispatch to " + x.destination}{" "}
                · {x.state}
                {x.reason ? " · " + x.reason : ""}
              </p>
            ))}
            {awaiting && (
              <p>
                An independent sample opening is pending. A manager or
                administrator records it under Stock control → Independent
                sample openings before this bag can be used or sent.
              </p>
            )}
            {!bag.used && desk && !awaiting && (
              <details>
                <summary>Transfer sealed bag</summary>
                {bag.routeState === "TRAINING" && (
                  <p className="note">
                    Training only · No approved receiving points for this school
                    yet.
                  </p>
                )}
                {otherRequester ? (
                  <p className="note">
                    Only the original requester can dispatch this bag.
                  </p>
                ) : expired ? (
                  <p className="note">
                    The dispatch check expired. Cancel the opening in Stock
                    control and request another check.
                  </p>
                ) : !destinations.length ? (
                  <p className="note">
                    Dispatch paused. Check the school’s receiving points and
                    staffing. Cancel outdated checks in Stock control.
                  </p>
                ) : (
                  <form onKeyDown={requireExplicitAction}
                    className="stack"
                    key={dispatch?.id ?? "request"}
                    onChange={resetPackingChecks} onSubmit={(e) => transfer(e)}
                  >
                    <label>
                      Send to
                      <select
                        name="destination"
                        required
                        value={selected}
                        onChange={(e) => setRoute(e.target.value)}
                      >
                        {!dispatch && (
                          <option value="">Choose warehouse</option>
                        )}
                        {destinations.map((x: string) => (
                          <option key={x} value={x}>
                            {x}
                          </option>
                        ))}
                      </select>
                    </label>
                    {dispatch ? (
                      <>
                        <label>
                          Physical seal ID at dispatch
                          <input name="seal" maxLength={100} required />
                        </label>
                        <label>
                          Dispatch reference
                          <input name="reference" required />
                        </label>
                        <label>
                          Arrival (IST)
                          <input
                            type="datetime-local"
                            name="arrival"
                            required
                          />
                        </label>
                        <label>
                          <input type="checkbox" required /> I verified the
                          label and intact seal at dispatch.
                        </label>
                        <button>Dispatch bag</button>
                      </>
                    ) : (
                      <>
                        <p>
                          A manager or administrator must open a sample for this
                          destination and pass it before dispatch.
                        </p>
                        <button>Request sample opening</button>
                      </>
                    )}
                  </form>
                )}
              </details>
            )}
            {!bag.used && !awaiting && !dispatch && (
              <form onKeyDown={requireExplicitAction} className="stack" onChange={resetPackingChecks} onSubmit={(e) => submit(e, bag)}>
                <label>
                  After opening
                  <select name="recipeId">
                    <option value="">Return to loose stock</option>
                    {desk?.recipes.map((r: any) => (
                      <option key={r.id} value={r.id}>
                        Repack · {r.id}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Reason
                  <input name="reason" minLength={3} required />
                </label>
                <label className="actions">
                  <input type="checkbox" required />I checked the contents and
                  removed the old label
                </label>
                <button>Unpack or repack</button>
              </form>
            )}
          </div>
        )}
        {desk && (
          <details className="box">
            <summary>
              Sealed transfers ·{" "}
              {desk.transfers.items.filter((x: any) => !x.received).length} in
              transit
            </summary>
            <p>
              Use Check bag to dispatch. Confirm receipt only after checking the
              physical seal. Report damage separately and leave the transfer
              open.
            </p>
            {desk.transfers.items.map((x: any) => (
              <article className="line stack" key={x.id}>
                <b>
                  {x.reference} · {x.origin} → {x.destination}
                </b>
                <small>
                  {x.bagId} · {x.sender} · {stamp(x.created)}
                </small>
                {x.received ? (
                  <p>
                    Received {x.receipt} · {x.receiver} · {stamp(x.received)}
                  </p>
                ) : (
                  <>
                    <strong>
                      {Date.parse(x.expectedAt) < Date.now()
                        ? "Overdue"
                        : "Due"}{" "}
                      {stamp(x.expectedAt)}
                    </strong>
                    {x.destination === location && (
                      <form onKeyDown={requireExplicitAction} className="stack" onChange={resetPackingChecks} onSubmit={(e) => transfer(e, x)}>
                        <Scanner
                          label="Scan delivery label"
                          onStart={() =>
                            arrivals((prev) => ({ ...prev, [x.id]: "" }))
                          }
                          onCode={(id) =>
                            arrivals((prev) => ({ ...prev, [x.id]: id }))
                          }
                        />
                        <label>
                          Scan incoming bag
                          <input
                            name="scan"
                            value={incoming[x.id] ?? ""}
                            onChange={(e) =>
                              arrivals({ ...incoming, [x.id]: e.target.value })
                            }
                            required
                          />
                        </label>
                        <div key={incoming[x.id] ?? ""} className="stack">
                          <label>
                            Physical seal ID on arrival
                            <input name="seal" maxLength={100} required />
                          </label>
                          <label>
                            Receipt reference
                            <input name="reference" required />
                          </label>
                          <label>
                            <input required type="checkbox" /> I checked the
                            intact seal on arrival.
                          </label>
                          {x.replacement && (
                            <label>
                              <input required type="checkbox" name="counted" />{" "}
                              I counted every replacement title against the
                              school booklist.
                            </label>
                          )}
                          <button>Receive sealed bag</button>
                        </div>
                      </form>
                    )}
                  </>
                )}
              </article>
            ))}
          </details>
        )}
        {desk && (
          <form onKeyDown={requireExplicitAction} className="box stack" onChange={resetPackingChecks} onSubmit={(e) => submit(e)}>
            <p>
              Buildable quantities are alternatives. The combined plan checks
              shared items across all selected sets.
            </p>
            {!desk.recipes.length && <p>No published sets at this location.</p>}
            {desk.recipes.map((r: any) => (
              <div key={r.id} className="line stack">
                <b>
                  {[
                    r.detail.academicYear,
                    "Class " + r.detail.classLabel,
                    r.detail.section,
                    r.detail.language2,
                    r.detail.language3,
                    r.detail.kind,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </b>
                <small>
                  {r.sealed} sealed · {r.buildable} buildable from loose stock
                </small>
                <details>
                  <summary>Check contents</summary>
                  {r.detail.items.map((x: any) => (
                    <p key={x.skuId}>
                      {x.skuId} · {x.title} × {x.quantity} {x.edition}
                    </p>
                  ))}
                </details>
                <label>
                  Pack {r.id}
                  <input
                    type="number"
                    min={0}
                    max={Math.min(50, r.buildable)}
                    value={plan[r.id] || ""}
                    onChange={(e) =>
                      update({ ...plan, [r.id]: Number(e.target.value) })
                    }
                  />
                </label>
              </div>
            ))}
            {!!unavailable.length && (
              <div role="alert" className="error">
                <p>
                  These selected booklists are no longer available. Review the
                  remaining sets before packing.
                </p>
                {unavailable.map((row) => (
                  <button
                    key={row.recipeId}
                    type="button"
                    className="light"
                    onClick={() => update({ ...plan, [row.recipeId]: 0 })}
                  >
                    Remove {row.quantity} × {row.recipeId}
                  </button>
                ))}
              </div>
            )}
            {total > 50 && <p>Pack at most 50 bags at once.</p>}
            {shortages.map(([sku, n]) => (
              <p key={sku}>
                {sku} · {n} copies needed across these sets. Reduce quantities.
              </p>
            ))}
            <label>
              Batch reference or reason
              <input name="reason" minLength={3} required />
            </label>
            <label className="actions">
              <input type="checkbox" required />I checked all editions and
              quantities
            </label>
            <button
              disabled={
                !total ||
                total > 50 ||
                !!unavailable.length ||
                !!shortages.length
              }
            >
              Seal selected bags
            </button>
          </form>
        )}
      </fieldset>
    </fieldset>
  );
}
