import { requireExplicitAction, resetVerification } from "./explicitAction";
import {PrintLanguage} from "./PrintLanguage";
import {schoolPrint} from "./schoolPrint";
import React, { useEffect, useRef, useState } from "react";
import { call } from "../../packages/api-client/browser";
import type {
  DeliveryCase,
  DeliveryDesk,
  DeliveryList,
} from "../../packages/contracts/deliveries";
import type {
  Fulfilment,
  Plan,
  Shipment,
} from "../../packages/contracts/fulfilment";
import { stamp, useTask } from "../../packages/ui/shared";
import { Scanner } from "./Scanner";
import { BagQR, classNameFor, contents, csvCell } from "./SchoolRecords";
import { Receipt, Dispatch, type Submit } from "./SchoolActions";

type Staff = { userId: string; role: string; locations: string[] };
type Command =
  | Parameters<Submit>[0]
  | "rejectDelivery"
  | "returnDelivery"
  | "packReplacement";
type Save = (
  op: Command,
  body: Record<string, unknown>,
  id?: string,
  saved?: () => void,
) => void;
type Line = { skuId: string; title: string; edition: string; quantity: number };
const names = {
  DAMAGED_SEAL: "Damaged seal",
  MISSING_BOOKS: "Missing books",
  WRONG_CLASS: "Wrong class",
};
const status = (c: DeliveryCase) =>
  c.rejectedAgain
    ? "Replacement rejected"
    : c.received
      ? "Acknowledged"
      : c.dispatched
        ? "In transit"
        : c.packed
          ? "Packed"
          : c.returned
            ? "Returned"
            : "Awaiting return";
const readCounts = (items: Line[], f: FormData) =>
  items.map(({ skuId }, i) => ({ skuId, quantity: Number(f.get("line" + i)) }));
function Counts({ items }: { items: Line[] }) {
  return (
    <fieldset>
      <legend>Count every title, including zero copies</legend>
      {items.map((x, i) => (
        <label key={x.skuId}>
          {x.title} {x.edition} · {x.skuId} · expected {x.quantity}
          <input
            name={"line" + i}
            type="number"
            inputMode="numeric"
            required
            min={0}
            max={x.quantity}
          />
        </label>
      ))}
    </fieldset>
  );
}
function Reject({
  row,
  plan,
  lists,
  submit,
}: {
  row: Shipment;
  plan: Plan;
  lists: DeliveryList[];
  submit: Save;
}) {
  const [kind, choose] = useState<keyof typeof names | "">("");
  const [listId, selectList] = useState("");
  const choices = lists.filter(
    (x) =>
      x.schoolId === plan.schoolId &&
      x.grade !== plan.classLabel &&
      x.year === plan.year &&
      x.kind === plan.kind &&
      x.active,
  );
  const labels = new Map<string, number>();
  for (const x of choices)
    labels.set(x.description, (labels.get(x.description) ?? 0) + 1);
  const target = kind === "WRONG_CLASS"
    ? choices.find((x) => x.id === listId)
    : undefined;
  return (
    <form onKeyDown={requireExplicitAction}
      className="sf-panel stack"
      onChange={resetVerification}
      onSubmit={(e) => {
        e.preventDefault();
        if (!kind || (kind === "WRONG_CLASS" && !target)) return;
        const form = new FormData(e.currentTarget);
        const expected = target?.id ?? plan.id;
        const observed =
          kind === "MISSING_BOOKS" ? readCounts(plan.items, form) : [];
        if (
          !confirm(
            "Reject " +
              row.reference +
              " for " +
              plan.school +
              "? The original will be blocked from receipt." +
              (target
                ? "\n\nSent: " + classNameFor(plan) +
                  "\nReplace with: " + target.description + " · " + target.id
                : ""),
          )
        )
          return;
        submit(
          "rejectDelivery",
          {
            bagId: row.bagId,
            kind,
            expected,
            reason: form.get("reason"),
            observed,
            checked: true,
          },
          row.id,
        );
      }}
    >
      <h3>
        {plan.school} · {classNameFor(plan)}
      </h3>
      <p>
        {row.reference} · {contents(plan)}
      </p>
      <label>
        Problem
        <select
          required
          value={kind}
          onChange={(e) => {
            selectList("");
            choose(e.target.value as typeof kind);
          }}
        >
          <option value="">Choose what happened</option>
          {Object.entries(names).map(([k, n]) => (
            <option key={k} value={k}>
              {n}
            </option>
          ))}
        </select>
      </label>
      {kind && (
        <fieldset key={kind}>
          {kind === "DAMAGED_SEAL" && (
            <p className="note">
              Keep the bag closed. Record the torn or damaged seal and set the
              bag aside.
            </p>
          )}
          {kind === "MISSING_BOOKS" && <Counts items={plan.items} />}
          {kind === "WRONG_CLASS" && (
            <label>
              Expected class and booklist
              <select
                name="expected"
                required
                value={target?.id ?? ""}
                onChange={(e) => selectList(e.target.value)}
              >
                <option value="">Choose the intended class</option>
                {choices.map((x) => (
                  <option value={x.id} key={x.id}>
                    {x.description}
                    {labels.get(x.description)! > 1 ? " · " + x.id : ""}
                  </option>
                ))}
              </select>
              {!choices.length && (
                <small>
                  No other published class for this school, year and list type.
                  Contact the booklist administrator.
                </small>
              )}
            </label>
          )}
          {target && (
            <section className="sf-highlight" aria-live="polite">
              <strong>Requested replacement · {target.description}</strong>
              <small>Booklist ID · {target.id}</small>
              {target.items.map((x) => (
                <p key={x.skuId}>
                  {x.quantity} × {x.title} {x.edition} · {x.skuId}
                </p>
              ))}
            </section>
          )}
          <label>
            Rejection notes
            <textarea name="reason" minLength={3} maxLength={300} required />
          </label>
          <label className="row" key={target?.id ?? ""}>
            <input type="checkbox" required /> I isolated the bag and checked
            the discrepancy.{target && " I verified the replacement booklist."}
          </label>
          <button disabled={kind === "WRONG_CLASS" && !target}>
            Reject delivery
          </button>
        </fieldset>
      )}
    </form>
  );
}

function ReturnBag({
  c,
  original,
  submit,
}: {
  c: DeliveryCase;
  original: DeliveryList;
  submit: Save;
}) {
  const [bag, scan] = useState("");
  return (
    <form onKeyDown={requireExplicitAction}
      className="sf-panel stack"
      onChange={resetVerification}
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        if (
          bag.trim() !== c.bagId ||
          !confirm(
            "Retire the original bag and move the counted copies into quarantine? Missing copies will be recorded separately for investigation.",
          )
        )
          return;
        submit(
          "returnDelivery",
          {
            bagId: bag.trim(),
            reference: form.get("reference"),
            counted: readCounts(original.items, form),
            checked: true,
          },
          c.id,
        );
      }}
    >
      <h3>Warehouse return</h3>
      <Scanner
        label="Scan returned bag"
        photoLabel="Returned bag photo"
        onCode={scan}
        onStart={() => scan("")}
      />
      <label>
        Returned bag ID
        <input
          required
          autoComplete="off"
          value={bag}
          onChange={(e) => scan(e.target.value)}
        />
      </label>
      {bag && bag.trim() !== c.bagId && (
        <p role="alert" className="note">
          The scanned bag does not match this return.
        </p>
      )}
      {bag.trim() === c.bagId && (
        <>
          <label>
            Return reference
            <input
              required
              maxLength={100}
              name="reference"
              pattern={"[A-Za-z0-9_.\\-]+"}
            />
          </label>
          <Counts items={original.items} />
          <label className="row">
            <input required type="checkbox" /> I have custody of the return and
            counted the books.
          </label>
          <button>Confirm warehouse return</button>
        </>
      )}
    </form>
  );
}
function history(c: DeliveryCase) {
  const rows = [
    {
      time: c.rejected,
      actor: c.reported,
      title: "School rejected",
      text: names[c.kind] + " · " + c.reason,
    },
  ];
  if (c.returned)
    rows.push({
      time: c.returned,
      actor: c.warehouse!,
      title: "Warehouse return",
      text:
        c.returnRef +
        " · " +
        c.counted!.reduce((n, x) => n + x.quantity, 0) +
        " copies quarantined",
    });
  if (c.packed)
    rows.push({
      time: c.packed,
      actor: c.packer!,
      title: "Replacement packed",
      text: c.newBag!,
    });
  if (c.dispatched)
    rows.push({
      time: c.dispatched,
      actor: c.sender!,
      title: "Replacement dispatched",
      text: c.dispatchRef + " → " + c.destination,
    });
  if (c.received)
    rows.push({
      time: c.received,
      actor: c.receiver!,
      title: "School acknowledged",
      text:
        c.receipt +
        " · " +
        (c.seal ? "Matched seal " + c.seal : "Check seal record"),
    });
  return rows;
}
function History({ c }: { c: DeliveryCase }) {
  const rows = history(c);
  const [at, seek] = useState(-1),
    [playing, play] = useState(false);
  const end = at === rows.length - 1;
  useEffect(() => {
    if (!playing || end) return;
    const timer = setTimeout(() => seek(at + 1), 3400);
    return () => clearTimeout(timer);
  }, [playing, end, at]);
  if (at < 0)
    return (
      <div className="stack">
        <div className="row">
          <h3>Case history</h3>
          <button
            className="light"
            onClick={() => {
              seek(0);
              play(true);
            }}
          >
            Replay case
          </button>
        </div>
        {rows.map((r) => (
          <div className="sf-highlight" key={r.title}>
            <b>{r.title}</b> · {stamp(r.time)} · {r.actor}
            <p>{r.text}</p>
          </div>
        ))}
      </div>
    );
  const r = rows[at];
  return (
    <div className="sf-highlight stack">
      <span className="tag">
        Read-only replay · {at + 1} / {rows.length}
      </span>
      <h3>{r.title}</h3>
      <p>{r.text}</p>
      <small>
        {r.actor} · {stamp(r.time)}
      </small>
      <div className="row">
        <button
          disabled={!at}
          onClick={() => {
            play(false);
            seek(at - 1);
          }}
        >
          Previous
        </button>
        <button
          onClick={() => {
            if (end) seek(0);
            play(end || !playing);
          }}
        >
          {end ? "Restart" : playing ? "Pause" : "Play"}
        </button>
        <button
          disabled={end}
          onClick={() => {
            play(false);
            seek(at + 1);
          }}
        >
          Next
        </button>
        <button
          className="light"
          onClick={() => {
            play(false);
            seek(-1);
          }}
        >
          Close replay
        </button>
      </div>
    </div>
  );
}
function exportCases(data: DeliveryDesk,lang:string) {
  const tr=schoolPrint(lang);
  const rows = [
    [
      "Original dispatch",
      "Bag",
      "School",
      "Class sent",
      "Expected list",
      "Problem",
      "Reported by",
      "Rejected UTC",
      "Reason",
      "School count",
      "Warehouse return",
      "Warehouse operator",
      "Returned UTC",
      "Return count",
      "New bag",
      "Packed by",
      "Packed UTC",
      "New dispatch",
      "Sent by",
      "Sent UTC",
      "Destination",
      "Seal matched",
      "Receipt",
      "Receiver",
      "Received UTC",
      "Status",
      "Copies still missing",
      "Copies awaiting warehouse action or review",
    ].map(tr),
  ];
  const tally = (counts: DeliveryCase["counted"]) =>
    counts?.map((l) => l.skuId + " × " + l.quantity).join(" | ") ?? "";
  for (const c of data.cases) {
    const orig = data.lists.find((x) => x.id === c.recipeId)!,
      want = data.lists.find((x) => x.id === c.expected)!;
    rows.push(
      [
        c.reference,
        c.bagId,
        want.school,
        orig.description,
        want.description,
        tr(names[c.kind]),
        c.reported,
        c.rejected,
        c.reason,
        tally(c.observed),
        c.returnRef,
        c.warehouse,
        c.returned,
        tally(c.counted),
        c.newBag,
        c.packer,
        c.packed,
        c.dispatchRef,
        c.sender,
        c.dispatched,
        c.destination,
        c.seal,
        c.receipt,
        c.receiver,
        c.received,
        tr(status(c)),
        String(c.missingNow),
        String(c.inventoryOpen),
      ].map((v) => v ?? ""),
    );
  }
  const url = URL.createObjectURL(
    new Blob(
      ["\ufeff" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n")],
      { type: "text/csv;charset=utf-8" },
    ),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "NBBH-delivery-exceptions.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function CasePanel({
  onInspect,
  c,
  user,
  desk,
  snapshot,
  submit,
}: {
  c: DeliveryCase;
  user: Staff;
  onInspect: (id:string)=>void;
  desk: DeliveryDesk;
  snapshot: Fulfilment;
  submit: Save;
}) {
  const original = desk.lists.find((x) => x.id === c.recipeId)!,
    expected = desk.lists.find((x) => x.id === c.expected)!;
  const warehouse = user.role === "WAREHOUSE" && c.origin === user.locations[0],
    campus = user.role === "WAREHOUSE" && c.destination === user.locations[0];
  const ready = snapshot.waiting.find((w) => w.id === c.newBag),
    shipment = snapshot.shipments.find((t) => t.id === c.shipment);
  const plan = snapshot.plans.find((p) => p.id === c.expected);
  const missing = original.items
    .map((x) => ({
      ...x,
      n:
        x.quantity -
        (c.counted?.find((y) => y.skuId === x.skuId)?.quantity ?? x.quantity),
    }))
    .filter((x) => x.n > 0);
  return (
    <article className="sf-panel stack">
      <span className="tag">
        {names[c.kind]} · {status(c)}
      </span>
      <h3>
        {expected.school} · {expected.description}
      </h3>
      {c.kind === "WRONG_CLASS" && (
        <small>Replacement booklist ID · {expected.id}</small>
      )}
      <p>
        {c.reference} · {c.origin} → {c.destination}
      </p>
      <p>
        Rejected bag <code>{c.bagId}</code> · {original.description}
      </p>
      <div className="note">
        <b>{c.reason}</b>
        {original.items.map((item) => {
          const reported = c.observed.find((x) => x.skuId === item.skuId),
            counted = c.counted?.find((x) => x.skuId === item.skuId);
          return (
            <p key={item.skuId}>
              {item.title} · {item.quantity} sent{" "}
              {reported && " · " + reported.quantity + " at school"}{" "}
              {counted && " · " + counted.quantity + " counted at return"}
            </p>
          );
        })}
      </div>
      {!!missing.length && (
        <p className="note">
          {c.missingNow ? "Inventory investigation open · "+c.missingNow+" still missing" : "Original shortage accounted for"} ·{" "}
          {missing.map((x) => x.n + " × " + x.title).join(", ")} missing at
          return
        </p>
      )}
      {c.returned && (user.role==="ADMIN" || user.locations[0]===c.origin) && (
        <div className="row">
          <span>{c.inventoryOpen} copies awaiting warehouse action or review</span>
          <button type="button" className="light" onClick={()=>onInspect(c.id)}>View return inspection</button>
        </div>
      )}
      {!c.returned && warehouse && (
        <ReturnBag c={c} original={original} submit={submit} />
      )}
      {!c.returned && !warehouse && (
        <p>
          Keep the rejected bag separate until the warehouse takes custody. No
          school receipt was issued.
        </p>
      )}
      {c.returned && !c.newBag && warehouse && (
        <form onKeyDown={requireExplicitAction}
          key={String(plan?.active)}
          onSubmit={(e) => {
            e.preventDefault();
            if (
              confirm(
                "Pack one replacement from available stock for " +
                  expected.school +
                  " · " +
                  expected.description +
                  (c.kind === "WRONG_CLASS" ? " · " + expected.id : "") +
                  "?",
              )
            )
              submit(
                "packReplacement",
                { recipeId: expected.id, checked: true },
                c.id,
              );
          }}
        >
          <h3>Replacement booklist</h3>
          {expected.items.map((x) => (
            <p key={x.skuId}>
              {x.quantity} × {x.title} {x.edition} · {x.skuId}
            </p>
          ))}
          {plan && plan.buildable > 0 ? (
            <>
              <label className="row">
                <input type="checkbox" required /> {!plan.active && "This list was superseded. Use the original approved edition for this replacement only."} I verified the class,
                editions and quantities.
              </label>
              <button>Pack replacement</button>
            </>
          ) : (
            <p className="note">
              {plan
                ? "Insufficient loose stock. Replenish the packing station first."
                : "Booklist unavailable. Ask the booklist administrator to review this case."}
            </p>
          )}
        </form>
      )}
      {c.newBag && !c.dispatched && warehouse && ready && plan && (
        <>
          <div className="sf-label">
            <BagQR id={c.newBag} />
            <div>
              <b>Replacement bag</b>
              <p>{c.newBag}</p>
              <small>Print this class label in Packing &amp; dispatch.</small>
            </div>
          </div>
          {ready.check === "PENDING" || ready.check === "INVESTIGATE" ? (
            <p className="note">
              Independent {ready.stage === "PACK" ? "packing" : "dispatch"}{" "}
              check needed. A different checker must inspect and reseal this set
              in Mobile handover.
            </p>
          ) : (
            <Dispatch
              waiting={[ready]}
              plans={[plan]}
              user={user.userId}
              destinations={[c.destination]}
              submit={submit}
              now={Date.parse(snapshot.asOf)}
            />
          )}
        </>
      )}
      {c.rejectedAgain && (
        <p className="note">
          The replacement was also rejected. Follow the case for {c.dispatchRef}
          .
        </p>
      )}
      {campus && shipment && !shipment.received && !c.rejectedAgain && plan && (
        <Receipt rows={[shipment]} plans={[plan]} submit={submit} />
      )}
      {c.received && (
        <div className="mh-result">
          <b>Replacement acknowledged · {c.receipt}</b>
          <p>
            {c.receiver} · {stamp(c.received)} ·{" "}
            {c.seal ? "Matched seal " + c.seal : "Check receipt"}
          </p>
        </div>
      )}
      <History c={c} key={status(c)} />
    </article>
  );
}
export function DeliveryExceptions({
  user,
  initial,
  onInspect,
}: {
  user: Staff;
  initial: string;
  onInspect: (id:string)=>void;
}) {
  const [lang,setLang]=useState("en");
  const [data, set] = useState<{ desk: DeliveryDesk; snapshot: Fulfilment }>();
  const [scan, enter] = useState(initial),
    [selected, pick] = useState(""),
    [notice, say] = useState(""),
    [failed, stale] = useState(false);
  const { busy, alert, run, setError } = useTask(),
    intent = useRef({ command: "", key: "" }),
    top = useRef<HTMLDivElement>(null);
  const operator = user.role === "WAREHOUSE",
    site = user.locations[0];
  async function load() {
    try {
      const [desk, snapshot] = await Promise.all([
        call("deliveryDesk"),
        call("schoolFulfilment"),
      ]);
      set({ desk, snapshot });
      stale(false);
    } catch (e) {
      set(undefined);
      stale(true);
      throw e;
    }
  }
  useEffect(() => {
    top.current?.scrollIntoView({ block: "start" });
    void run(load);
  }, []);
  const submit: Save = (op, body, id, saved) => {
    if (!operator || failed) return;
    void run(async () => {
      say("");
      const command = JSON.stringify([op, id, body]);
      if (command !== intent.current.command)
        intent.current = { command, key: crypto.randomUUID() };
      try {
        await call(op, { body, id, key: intent.current.key });
      } catch (e: any) {
        if (e.name === "AbortError" || e instanceof TypeError)
          throw Error(
            "No confirmation received. Refresh cases to check the latest status before repeating this action.",
          );
        if (e.code === "WRONG_SECURITY_SEAL")
          throw Error("Seal mismatch. Set the bag aside and verify the label.");
        if (e.code === "NO_SHORTAGE")
          throw Error(
            "All copies are present. Check the counts before reporting a shortage.",
          );
        if (e.code === "STOCK_CONFLICT")
          throw Error(
            "Stock changed. Refresh the case and check the available books.",
          );
        if (e.status === 409 || e.status === 412) await load();
        throw e;
      }
      if (op === "rejectDelivery") {
        pick(id!);
        enter("");
      }
      intent.current.command = "";
      saved?.();
      const feedback = {
        rejectDelivery: "School rejection recorded. No receipt issued.",
        returnDelivery:
          "Warehouse return confirmed. Return inspection tasks created.",
        packReplacement: "Replacement packed. Request independent inspection.",
        requestOpening: "Dispatch check requested.",
        sendBag: "Replacement dispatched.",
        receiveBag: "Replacement acknowledged.",
        bulkPack: "Packed.",
      };
      say(feedback[op]);
      top.current?.scrollIntoView({ block: "start" });
      await load();
    });
  };
  const desk = data?.desk,
    snapshot = data?.snapshot,
    code = scan.trim();
  const incoming = snapshot?.shipments.find(
    (x) => x.bagId === code && !x.received && x.destination === site,
  );
  const plan = snapshot?.plans.find((x) => x.id === incoming?.recipeId);
  const cases = desk?.cases ?? [],
    active = cases.filter((x) => !x.received && !x.rejectedAgain);
  const selectedCase =
    cases.find((x) => x.id === selected) ?? active[0] ?? cases[0];
  const prior = code && cases.find((x) => x.bagId === code);
  return (
    <div className="sf stack" ref={top}>
      <div className="row">
        <div>
          <span className="tag">
            {user.role === "ADMIN" ? "All locations" : site} ·{" "}
            {operator ? "Station staff" : "Read only"}
          </span>
          <h2>Delivery exceptions</h2>
        </div>
        <button disabled={busy} className="light" onClick={() => run(load)}>
          Refresh cases
        </button>
        {desk && cases.length > 0 && (
          <><PrintLanguage value={lang} onChange={setLang}/>
          <button className="light" onClick={() => exportCases(desk,lang)}>
            Export cases
          </button></>
        )}
      </div>
      {alert}
      {notice && (
        <p role="status" className="sf-highlight">
          {notice}
        </p>
      )}
      {failed && (
        <p className="note">Refresh the case list before continuing.</p>
      )}
      {desk && snapshot && (
        <fieldset disabled={busy} className="stack">
          <div className="sf-metrics">
            {[
              ["Awaiting return", active.filter((c) => !c.returned).length],
              [
                "At warehouse",
                active.filter((c) => c.returned && !c.dispatched).length,
              ],
              ["In transit", active.filter((c) => c.dispatched).length],
              ["Acknowledged", cases.filter((c) => c.received).length],
            ].map(([name, n]) => (
              <div key={name}>
                <span>{name}</span>
                <b>{n}</b>
              </div>
            ))}
          </div>
          {operator && (
            <section className="sf-panel stack">
              <div className="row">
                <h3>Report an incoming delivery</h3>
                <Scanner
                  label="Scan problem bag"
                  photoLabel="Problem bag photo"
                  onCode={enter}
                  onStart={() => enter("")}
                />
              </div>
              <label>
                Incoming bag ID
                <input
                  autoComplete="off"
                  value={scan}
                  onChange={(e) => {
                    enter(e.target.value);
                    setError("");
                    say("");
                  }}
                  placeholder="Scan a delivery label or enter the bag ID"
                />
              </label>
              {code && (
                <button className="light" onClick={() => enter("")}>
                  Clear scan
                </button>
              )}
              {incoming && plan && incoming.origin === plan.schoolId ? (
                <Reject
                  key={incoming.id}
                  row={incoming}
                  plan={plan}
                  lists={desk.lists}
                  submit={submit}
                />
              ) : (
                code && (
                  <p className="note">
                    {prior
                      ? "Already rejected · " + prior.reference
                      : "No open school delivery for this bag at your receiving point. Check the QR and route."}
                  </p>
                )
              )}
            </section>
          )}
          {!code &&
            (!cases.length ? (
              <p>No rejection cases at this location.</p>
            ) : (
              <label>
                Delivery case
                <select
                  value={selectedCase.id}
                  onChange={(e) => {
                    pick(e.target.value);
                    setError("");
                    say("");
                  }}
                >
                  {cases.map((c) => {
                    const want = desk.lists.find((x) => x.id === c.expected)!;
                    return (
                      <option key={c.id} value={c.id}>
                        {want.school} · Class {want.grade} · {c.reference} ·{" "}
                        {names[c.kind]} · {status(c)}
                      </option>
                    );
                  })}
                </select>
              </label>
            ))}
          {(!code || prior) && selectedCase && (
            <CasePanel
              onInspect={onInspect}
              key={(prior || selectedCase).id}
              c={prior || selectedCase}
              desk={desk}
              user={user}
              snapshot={snapshot}
              submit={submit}
            />
          )}
        </fieldset>
      )}
    </div>
  );
}
