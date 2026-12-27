import {PrintLanguage} from "./PrintLanguage";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { call } from "../../packages/api-client";
import type {
  Fulfilment as Snapshot,
  Plan,
  Shipment,
  Waiting,
} from "../../packages/contracts/fulfilment";
import { explain, stamp, useTask } from "../../packages/ui/shared";
import { Pack, Dispatch, Receipt, type Submit } from "./SchoolActions";
import { ReceivingPoints } from "./ReceivingPoints";
import { HandoverProgress, PhoneDesk, TransferResult } from "./MobileHandover";
import {
  ClassRecords,
  classNameFor,
  contents,
  exportRegister,
  deliveryStatus,
} from "./SchoolRecords";

type Staff = { role: string; userId: string; locations: string[] };
type Group = { plan: Plan; waiting: Waiting[]; rows: Shipment[] };
function classes(data: Snapshot, receiving: boolean, site: string) {
  const groups = new Map<string, Group>();
  for (const plan of data.plans)
    groups.set(plan.id, { plan, waiting: [], rows: [] });
  if (!receiving)
    for (const b of data.waiting)
      if (!site || b.site === site) groups.get(b.recipeId)?.waiting.push(b);
  for (const s of data.shipments)
    if (!site || (receiving ? s.destination : s.origin) === site)
      groups.get(s.recipeId)?.rows.push(s);
  return [...groups.values()].filter(
    (g) =>
      g.rows.length ||
      g.waiting.length ||
      (!receiving &&
        g.plan.station &&
        g.plan.active &&
        (!site || g.plan.schoolId === site)),
  );
}
function counts(rows: Shipment[], now: number) {
  const received = rows.filter((s) => s.received).length,
    open = rows.length - received;
  return {
    received,
    open,
    late: rows.filter((s) => deliveryStatus(s, now) === "Overdue").length,
    matched: rows.filter((s) => s.seal).length,
  };
}
function Metrics({
  rows,
  waiting,
  now,
  receiving,
}: {
  rows: Shipment[];
  waiting: Waiting[];
  now: number;
  receiving: boolean;
}) {
  const { received, open, late, matched } = counts(rows, now);
  const tiles = receiving
    ? [
        ["Incoming transfers", rows.length],
        ["Acknowledged", received],
        ["Seals matched", matched],
        ["Still due", open],
      ]
    : [
        ["Packed at station", waiting.length],
        ["Dispatched", rows.length],
        ["In transit", open],
        ["Acknowledged", received],
      ];
  return (
    <>
      <div className="sf-metrics">
        {tiles.map(([label, n]) => (
          <div key={label}>
            <span>{label}</span>
            <b>{n}</b>
          </div>
        ))}
      </div>
      {late > 0 && (
        <p className="note">
          {late} overdue · Check the route and expected arrival in the class
          records.
        </p>
      )}
    </>
  );
}

// Snapshot the visible transfers when replay opens. Only recorded custody
// events advance the counters. Pausing and seeking never send a command.
function Replay({
  rows,
  plans,
  close,
}: {
  rows: Shipment[];
  plans: Plan[];
  close: () => void;
}) {
  const [events] = useState(() => {
    const names = new Map(
      plans.map((p) => [p.id, p.school + " · " + classNameFor(p)]),
    );
    let sent = 0,
      received = 0;
    return rows
      .flatMap((s) => [
        { s, time: s.sent, inbound: false },
        ...(s.received ? [{ s, time: s.received, inbound: true }] : []),
      ])
      .sort(
        (a, b) =>
          Date.parse(a.time) - Date.parse(b.time) ||
          Number(a.inbound) - Number(b.inbound),
      )
      .map((e) => {
        if (e.inbound) received++;
        else sent++;
        return { ...e, name: names.get(e.s.recipeId), sent, received };
      });
  });
  const [pos, seek] = useState(0),
    [playing, play] = useState(true);
  const end = pos === events.length - 1;
  useEffect(() => {
    if (!playing || end) return;
    const timer = setTimeout(() => seek(pos + 1), 1300);
    return () => clearTimeout(timer);
  }, [pos, playing, end]);
  const e = events[pos];
  return (
    <section className="sf-panel stack">
      <div className="row">
        <h3>Transfer replay · Read only</h3>
        <button className="light" onClick={close}>
          Back to live
        </button>
      </div>
      <div className="sf-highlight">
        <span className="tag">
          {e.inbound ? "Received" : "Dispatched"} · {stamp(e.time)}
        </span>
        <h3>{e.name}</h3>
        <p>
          {e.s.origin} → {e.s.destination} · {e.s.bagId}
        </p>
        <p>
          {e.inbound
            ? [
                e.s.receipt,
                e.s.receiver,
                e.s.seal ? "Seal matched" : "Check receipt",
              ].join(" · ")
            : [e.s.reference, e.s.sender].join(" · ")}
        </p>
      </div>
      <p>
        {e.sent} dispatched · {e.sent - e.received} in transit · {e.received}{" "}
        acknowledged
      </p>
      <div className="row">
        <button
          onClick={() => {
            if (end) seek(0);
            play(end || !playing);
          }}
        >
          {end ? "Restart" : playing ? "Pause" : "Play"}
        </button>
        <input
          className="grow"
          aria-label="Transfer event"
          type="range"
          min={0}
          max={events.length - 1}
          value={pos}
          onChange={(ev) => {
            play(false);
            seek(+ev.target.value);
          }}
        />
        <span>
          {pos + 1} / {events.length}
        </span>
      </div>
    </section>
  );
}
function Overview({
  groups,
  receiving,
  now,
  choose,
}: {
  groups: Group[];
  receiving: boolean;
  now: number;
  choose: (id: string) => void;
}) {
  const schools = new Map<string, Group[]>();
  for (const g of groups) {
    if (!schools.has(g.plan.schoolId)) schools.set(g.plan.schoolId, []);
    schools.get(g.plan.schoolId)!.push(g);
  }
  if (!schools.size)
    return (
      <p className="sf-panel">
        {receiving
          ? "No deliveries match this receiving point and selection."
          : "No published classes or bags match this station and selection."}
      </p>
    );
  return (
    <>
      {[...schools].map(([id, items]) => {
        const rows = items.flatMap((g) => g.rows),
          { received } = counts(rows, now);
        return (
          <section key={id} className="stack">
            <div className="row sf-heading">
              <div>
                <span className="tag">School · {id}</span>
                <h2>{items[0].plan.school}</h2>
              </div>
              <b>
                {!receiving &&
                  items.reduce((n, g) => n + g.waiting.length, 0) +
                    " at station · "}
                {received} / {rows.length} received
              </b>
            </div>
            <div className="sf-classes">
              {items.map(({ plan: p, waiting, rows }) => {
                const { received, open, late, matched } = counts(rows, now);
                const pending = waiting.filter(
                  (b) => b.check === "PENDING" || b.check === "INVESTIGATE",
                ).length;
                return (
                  <article className="sf-panel stack" key={p.id}>
                    <h3>
                      {classNameFor(p)}
                      {!p.active && " · Archived"}
                    </h3>
                    <small>{contents(p)}</small>
                    {!receiving && p.station && (
                      <>
                        {p.bins.map((b) => (
                          <p key={b.site + b.label}>
                            {b.site} / {b.label} · Target {b.target} · Due{" "}
                            {b.due}
                          </p>
                        ))}
                        <p>
                          <b>{waiting.length} at station</b> · {pending}{" "}
                          awaiting checks ·{" "}
                          {waiting.filter((b) => b.reserved).length} reserved
                        </p>
                        {p.active && (
                          <p>
                            Loose stock can make {p.buildable} sets for this
                            class.
                          </p>
                        )}
                      </>
                    )}
                    <div>
                      <p>
                        {rows.length} dispatched · {open} in transit{" "}
                        {late > 0 && (
                          <strong className="sf-late"> · {late} overdue</strong>
                        )}
                      </p>
                      {rows.length > 0 && (
                        <progress
                          aria-label="Acknowledged transfers"
                          value={received}
                          max={rows.length}
                        />
                      )}
                      <p>
                        {received} received · {matched} seals matched
                      </p>
                    </div>
                    <button className="soft" onClick={() => choose(p.id)}>
                      View class
                    </button>
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}
    </>
  );
}

export function Fulfilment({
  user,
  receiving: initialDirection,
  mobile = false,
  onProblem,
}: {
  user: Staff;
  receiving: boolean;
  mobile?: boolean;
  onProblem?: (bag:string)=>void;
}) {
  const [lang,setLang]=useState("en");
  const [receiving, direction] = useState(initialDirection);
  const [last, recorded] = useState("");
  const admin = user.role === "ADMIN",
    worker = user.role === "WAREHOUSE";
  const [site, setSite] = useState(admin ? "" : user.locations[0]);
  const [school, setSchool] = useState(""),
    [q, search] = useState(""),
    [selected, select] = useState("");
  const [data, setData] = useState<Snapshot>(),
    [warning, warn] = useState(""),
    [notice, say] = useState("");
  const [replay, showReplay] = useState(false);
  const { run, lock, busy, alert, setError } = useTask();
  const seq = useRef(0),
    retry = useRef<{ command: string; key: string } | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!busy && feedback.current?.childElementCount)
      feedback.current.scrollIntoView({ block: "nearest" });
  }, [busy, notice]);
  const refresh = useCallback(async () => {
    const id = ++seq.current;
    try {
      const d = (await call("schoolFulfilment")) as Snapshot;
      if (seq.current === id) {
        setData(d);
        warn("");
      }
    } catch (e: any) {
      if (seq.current === id) {
        if ([401, 403].includes(e.status)) setData(undefined);
        warn(
          "Could not refresh. Check the connection before continuing. " +
            explain(e),
        );
      }
    }
  }, []);
  useEffect(() => {
    if (replay) return;
    const poll = () => {
      if (!lock.current && !document.hidden) void refresh();
    };
    poll();
    const interval = setInterval(poll, 20000);
    document.addEventListener("visibilitychange", poll);
    return () => {
      seq.current++;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [refresh, lock, replay]);
  const submit: Submit = (op, body, id, saved) => {
    if (!worker || replay || warning) return;
    void run(async () => {
      seq.current++;
      say("");
      recorded("");
      const command = JSON.stringify([op, id, body]);
      if (retry.current?.command !== command)
        retry.current = { command, key: crypto.randomUUID() };
      try {
        const result = await call(op, { body, id, key: retry.current.key });
        if (mobile && (op === "sendBag" || op === "receiveBag"))
          recorded(result.id);
      } catch (e: any) {
        if (e.code === "SCHOOL_DESTINATION_NOT_APPROVED") {
          await refresh();
          throw Error("This receiving point is no longer approved for the school. Keep the bag at the station and check the route.");
        }
        if (e.code === "WRONG_SECURITY_SEAL")
          throw Error("Seal mismatch. Set this bag aside. No stock was moved.");
        if (e.code === "ALREADY_RECEIVED") {
          await refresh();
          throw Error(
            "Already acknowledged. Check the receipt in the class records.",
          );
        }
        throw e;
      }
      retry.current = null;
      saved?.();
      say(
        op === "bulkPack"
          ? "Batch packed. Print class labels and arrange an independent sample check in Stock control."
          : op === "requestOpening"
            ? "Check requested. A different checker must open and reseal the bag in Mobile handover or Stock control. Refresh and rescan after approval."
            : op === "sendBag"
              ? "Dispatched · " + String(body.reference).toUpperCase()
              : "Acknowledged · " + String(body.reference).toUpperCase(),
      );
      await refresh();
    });
  };
  function clearFeedback() {
    recorded("");
    say("");
    setError("");
  }
  function choose(id: string) {
    select(id);
    clearFeedback();
    top.current?.scrollIntoView({ block: "start" });
  }
  const groups = data ? classes(data, receiving, site) : [];
  const sites = data
    ? [
        ...new Set(
          receiving
            ? data.shipments.map((s) => s.destination)
            : [
                ...data.plans.filter((p) => p.station).map((p) => p.schoolId),
                ...data.shipments.map((s) => s.origin),
              ],
        ),
      ].sort()
    : [];
  const schools = [
    ...new Map(groups.map((g) => [g.plan.schoolId, g.plan.school])).entries(),
  ];
  const visible = groups.filter(
    ({ plan: p }) =>
      (!school || p.schoolId === school) &&
      [
        p.school,
        p.schoolId,
        classNameFor(p),
        contents(p),
        ...p.bins.map((b) => b.label),
      ]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  const current = visible.find((g) => g.plan.id === selected);
  const scope = current ? [current] : selected ? [] : visible;
  const rows = scope.flatMap((g) => g.rows),
    waiting = scope.flatMap((g) => g.waiting),
    plans = scope.map((g) => g.plan);
  const now = data ? Date.parse(data.asOf) : 0;
  const openCases = data?.openExceptions && onProblem ? (
    <button type="button" className="light" disabled={busy} onClick={()=>onProblem("")}>
      Delivery exceptions awaiting replacement dispatch · {data.openExceptions}
    </button>
  ) : null;
  if (mobile && worker) {
    const recent = rows.find((t) => t.id === last);
    const group = recent && scope.find((g) => g.plan.id === recent.recipeId);
    const change = (inbound: boolean) => {
      if (inbound === receiving) return;
      direction(inbound);
      setSchool("");
      choose("");
      void refresh();
    };
    return (
      <PhoneDesk location={site}>
        {openCases}
        <div className="stack" ref={top}>
          <fieldset disabled={busy} className="mh-direction">
            <button
              type="button"
              aria-pressed={!receiving}
              onClick={() => change(false)}
            >
              Send bags
            </button>
            <button
              type="button"
              aria-pressed={receiving}
              onClick={() => change(true)}
            >
              Receive bags
            </button>
          </fieldset>
          <div className="row">
            <h3>{receiving ? "School receiving" : "Warehouse dispatch"}</h3>
            <button className="light" disabled={busy} onClick={refresh}>
              Refresh records
            </button>
          </div>
          {warning && (
            <p className="error" role="alert">
              {warning}
            </p>
          )}
          {!data && !warning && <p role="status">Loading school records…</p>}
          {data && (
            <>
              <fieldset className="mh-filters" disabled={busy}>
                <label>
                  School
                  <select
                    value={school}
                    onChange={(e) => {
                      setSchool(e.target.value);
                      choose("");
                    }}
                  >
                    <option value="">All schools</option>
                    {schools.map(([id, name]) => (
                      <option value={id} key={id}>
                        {name} · {id}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Class and booklist
                  <select
                    value={selected}
                    onChange={(e) => choose(e.target.value)}
                  >
                    <option value="">All classes</option>
                    {selected && !current && (
                      <option value={selected}>Class unavailable</option>
                    )}
                    {visible.map((g) => (
                      <option key={g.plan.id} value={g.plan.id}>
                        {g.plan.schoolId} · {classNameFor(g.plan)}
                      </option>
                    ))}
                  </select>
                </label>
              </fieldset>
              <div ref={feedback} className="sf-feedback" aria-live="polite">
                {notice && <p className="status">{notice}</p>}
                {recent && group && !busy && !warning && (
                  <TransferResult
                    row={recent}
                    plan={group.plan}
                    rows={group.rows}
                    receiving={receiving}
                  />
                )}
                {alert}
              </div>
              <fieldset
                disabled={busy || !!warning}
                key={JSON.stringify([school, selected, receiving])}
              >
                {receiving ? (
                  <Receipt
                    rows={rows}
                    onProblem={onProblem}
                    plans={plans}
                    submit={submit}
                    onBegin={clearFeedback}
                  />
                ) : (
                  <Dispatch
                    routeState={data.routeState}
                    waiting={waiting}
                    plans={plans}
                    user={user.userId}
                    destinations={data.destinations}
                    now={now}
                    submit={submit}
                    onBegin={clearFeedback}
                  />
                )}
              </fieldset>
              <fieldset disabled={busy}>
                <HandoverProgress
                  groups={visible}
                  receiving={receiving}
                  selected={selected}
                  choose={choose}
                />
              </fieldset>
              <small>
                Updated {stamp(data.asOf)} · Totals count transfers. Tap a class
                to limit scans to that booklist.
              </small>
            </>
          )}
        </div>
      </PhoneDesk>
    );
  }
  return (
    <div className="stack sf" ref={top}>
      <div className="row">
        <div className="grow">
          <span className="tag">
            {admin ? "All locations" : site} ·{" "}
            {worker ? "Station staff" : "Read only"}
          </span>
          <h2>{receiving ? "School receiving" : "Packing & dispatch"}</h2>
        </div>
        {!replay && (
          <button className="light" disabled={busy} onClick={refresh}>
            Refresh records
          </button>
        )}
      </div>
      {warning && (
        <p role="alert" className="error">
          {warning}
        </p>
      )}
      {!replay && openCases}
      {admin && !receiving && !replay && <ReceivingPoints user={user.userId} />}
      {!data && !warning && <p role="status">Loading school records…</p>}
      {data &&
        (replay ? (
          <Replay plans={plans} rows={rows} close={() => showReplay(false)} />
        ) : (
          <>
            <fieldset disabled={busy} className="sf-filters">
              {admin && (
                <label>
                  {receiving ? "Receiving point" : "Origin"}
                  <select
                    value={site}
                    onChange={(e) => {
                      setSite(e.target.value);
                      setSchool("");
                      choose("");
                    }}
                  >
                    <option value="">All locations</option>
                    {sites.map((id) => (
                      <option key={id}>{id}</option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                School
                <select
                  value={school}
                  onChange={(e) => {
                    setSchool(e.target.value);
                    choose("");
                  }}
                >
                  <option value="">All schools</option>
                  {schools.map(([id, name]) => (
                    <option key={id} value={id}>
                      {name} · {id}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Find class or book
                <input
                  type="search"
                  value={q}
                  placeholder="Class, year, language, title or bin"
                  onChange={(e) => {
                    search(e.target.value);
                    select("");
                    setError("");
                    say("");
                  }}
                />
              </label>
            </fieldset>
            {selected && (
              <div className="row">
                <h3 className="grow">
                  {current
                    ? current.plan.school + " · " + classNameFor(current.plan)
                    : "Class no longer in selection"}
                </h3>
                <button
                  className="soft"
                  disabled={busy}
                  onClick={() => choose("")}
                >
                  All classes
                </button>
              </div>
            )}
            <Metrics
              rows={rows}
              waiting={waiting}
              now={now}
              receiving={receiving}
            />
            <div className="row">
              <small className="grow">
                Updated {stamp(data.asOf)} · Each transfer counts once,
                including onward routes.
              </small>
              {!!rows.length && (
                <button
                  className="light"
                  disabled={busy}
                  onClick={() => showReplay(true)}
                >
                  Replay transfers
                </button>
              )}
              <PrintLanguage value={lang} onChange={setLang}/>
              {!!(waiting.length + rows.length) && (
                <button
                  className="light"
                  onClick={() =>
                    exportRegister(plans, rows, waiting, receiving, now,lang)
                  }
                >
                  Export CSV
                </button>
              )}
            </div>
            <div ref={feedback} className="sf-feedback">
              {notice && (
                <p className="status" role="status">
                  {notice}
                </p>
              )}
              {alert}
            </div>
            {worker && (
              <fieldset
                disabled={busy || !!warning}
                key={JSON.stringify([selected, school, q])}
              >
                {receiving ? (
                  <Receipt rows={rows} plans={plans} submit={submit} onProblem={onProblem} />
                ) : (
                  current?.plan.station && (
                    <>
                      <Pack plan={current.plan} submit={submit} />
                      {!!waiting.length && (
                        <Dispatch
                          routeState={data.routeState}
                          waiting={waiting}
                          plans={plans}
                          destinations={data.destinations}
                          user={user.userId}
                          now={now}
                          submit={submit}
                        />
                      )}
                    </>
                  )
                )}
              </fieldset>
            )}
            {current ? (
              <ClassRecords lang={lang}
                key={current.plan.id}
                plan={current.plan}
                rows={rows}
                waiting={waiting}
                receiving={receiving}
                now={now}
              />
            ) : (
              !selected && (
                <>
                  {!receiving && groups.length > 0 && (
                    <small>
                      Open a class for bag labels and dispatch records. Stock
                      can be shared between classes. Check each set against its
                      own booklist.
                    </small>
                  )}
                  <fieldset disabled={busy}>
                    <Overview
                      groups={visible}
                      receiving={receiving}
                      now={now}
                      choose={choose}
                    />
                  </fieldset>
                </>
              )
            )}
          </>
        ))}
    </div>
  );
}
