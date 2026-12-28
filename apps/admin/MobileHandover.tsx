import React, { useEffect, useRef, useState } from "react";
import { call } from "../../packages/api-client/browser";
import { useDeskPosting } from "./useDeskPosting";
import type {
  Fulfilment,
  Plan,
  Shipment,
  Waiting,
} from "../../packages/contracts/fulfilment";
import { stamp } from "../../packages/ui/shared";
import { Scanner } from "./Scanner";
import { SampleOpenings, type Opening } from "./SampleOpenings";
import { classNameFor, contents, sealStatus } from "./SchoolRecords";

type Staff = { role: string; userId: string; locations: string[] };
type Group = { plan: Plan; waiting: Waiting[]; rows: Shipment[] };

export function PhoneDesk({
  children,
  location,
}: {
  children: React.ReactNode;
  location: string;
}) {
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    top.current?.scrollIntoView({ block: "start" });
  }, []);
  return (
    <div className="sf mh stack" ref={top}>
      <div>
        <span className="tag">Staff desk · {location}</span>
        <h2>Mobile handover</h2>
      </div>
      {children}
      <small>
        Centre one QR at a time. Photos are read on this device. If the label is
        unclear, type its printed ID. Confirm only after inspecting the physical
        bag.
      </small>
    </div>
  );
}

export function HandoverProgress({
  groups,
  receiving,
  choose,
  selected,
}: {
  groups: Group[];
  receiving: boolean;
  choose: (id: string) => void;
  selected: string;
}) {
  const schools = new Map<string, Group[]>();
  for (const g of groups) {
    if (!schools.has(g.plan.schoolId)) schools.set(g.plan.schoolId, []);
    schools.get(g.plan.schoolId)!.push(g);
  }
  return (
    <section className="stack">
      <h3>Progress by school and class</h3>
      {!groups.length && (
        <p>
          {receiving
            ? "No incoming deliveries here yet."
            : "No sets or classes at this station."}
        </p>
      )}
      {[...schools.entries()].map(([id, items]) => {
        const rows = items.flatMap((g) => g.rows);
        return (
          <div className="sf-panel stack" key={id}>
            <div>
              <span className="tag">School · {id}</span>
              <h3>{items[0].plan.school}</h3>
              <p>
                {rows.filter((t) => t.received).length} / {rows.length} received
                · {rows.filter((t) => t.received && t.seal).length} seals
                matched
              </p>
            </div>
            {items.map(({ plan: p, rows, waiting }) => {
              const received = rows.filter((t) => t.received).length;
              return (
                <button
                  className="mh-lane"
                  type="button"
                  key={p.id}
                  aria-pressed={selected === p.id}
                  onClick={() => choose(selected === p.id ? "" : p.id)}
                >
                  <b>{classNameFor(p)}</b>
                  <span>
                    {!receiving && waiting.length + " at station · "}
                    {rows.length - received} in transit
                  </span>
                  {!!rows.length && (
                    <progress
                      value={received}
                      max={rows.length}
                      aria-label="Received sets"
                    />
                  )}
                  <span>
                    {received} / {rows.length} received ·{" "}
                    {rows.filter((t) => t.received && t.seal).length} seals
                    matched
                  </span>
                </button>
              );
            })}
          </div>
        );
      })}
    </section>
  );
}

export function TransferResult({
  row,
  plan,
  rows,
  receiving,
}: {
  row: Shipment;
  plan: Plan;
  rows: Shipment[];
  receiving: boolean;
}) {
  const received = rows.filter((t) => t.received).length;
  return (
    <section className="mh-result stack" aria-label="Last recorded transfer">
      <span className="tag">
        {receiving
          ? "Delivery acknowledged"
          : row.received
            ? "Received at destination"
            : "In transit"}
      </span>
      <b>
        {plan.school} · {classNameFor(plan)}
      </b>
      <p>
        {row.origin} → {row.destination} · {row.reference}
      </p>
      <code>Bag {row.bagId}</code>
      {receiving && row.received ? (
        <>
          <p>
            Seal · {sealStatus(row)} {row.seal}
          </p>
          <p>
            {row.receipt} · {row.receiver} · {stamp(row.received)}
          </p>
        </>
      ) : (
        <p>
          Sent by {row.sender} · {stamp(row.sent)}
        </p>
      )}
      <strong>
        {received} / {rows.length} received for this class
      </strong>
    </section>
  );
}

// The checker signs in separately. The sample ID, assigned bag, destination
// and current version all come from the server, never from the QR payload.
export function MobileChecks({ user }: { user: Staff }) {
  const [tasks, items] = useState<Opening[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [code, scan] = useState(""),
    [result, report] = useState("");
  const {
    feedback: status,
    busy,
    run,
    submit,
    refresh,
    pending,
    locked,
    setError,
  } = useDeskPosting("sample");
  const feedback = useRef<HTMLDivElement>(null);
  const load = async () => {
    const [desk, scope]: [{ items: Opening[] }, Fulfilment] = await Promise.all(
      [call("sampleDesk"), call("schoolFulfilment")],
    );
    setPlans(scope.plans);
    items(
      desk.items.filter((t) => ["PENDING", "INVESTIGATE"].includes(t.state)),
    );
  };
  useEffect(() => {
    void run(load);
  }, []);
  useEffect(() => {
    if (
      !busy &&
      feedback.current?.querySelector('[role="status"], [role="alert"]')
    )
      feedback.current.scrollIntoView({ block: "nearest" });
  }, [busy, result]);
  const current = tasks.filter((t) => t.bagId === code.trim());
  const task = current.length === 1 ? current[0] : null;
  const plan = plans.find((p) => p.id === task?.recipeId);
  const enter = (v: string) => {
    scan(v);
    report("");
    setError("");
  };
  return (
    <PhoneDesk
      location={user.role === "ADMIN" ? "All locations" : user.locations[0]}
    >
      <div className="row">
        <h3>Independent checks · {tasks.length} open</h3>
        <button
          className="light"
          disabled={busy || pending}
          onClick={() => refresh(load)}
        >
          Refresh checks
        </button>
      </div>
      <div ref={feedback}>
        {result && (
          <p className={result === "PASSED" ? "status" : "note"} role="status">
            {result === "PASSED"
              ? "Check passed. Return the resealed bag to the original requester."
              : "Hold this bag for investigation and recount."}
          </p>
        )}
        {status}
      </div>
      <fieldset disabled={busy || locked}>
        <div className="sf-panel stack">
          <div className="row">
            <Scanner
              label="Scan sample bag"
              photoLabel="Sample QR photo"
              onStart={() => enter("")}
              onCode={enter}
            />
          </div>
          <label>
            Sample bag ID
            <input
              autoComplete="off"
              value={code}
              onChange={(e) => enter(e.target.value)}
              placeholder="Scan or enter the chosen bag"
            />
          </label>
          {code.trim() && (!task || !plan) && (
            <p className="note">
              No unique open check for this bag here. Refresh checks or review
              Stock control.
            </p>
          )}
          {task && plan && (
            <div className="sf-highlight">
              <b>
                {plan.school} · {classNameFor(plan)}
              </b>
              <p>{contents(plan)}</p>
            </div>
          )}
        </div>
        {task &&
          plan &&
          (task.requester === user.userId ? (
            <p className="note">Another staff member must inspect this bag.</p>
          ) : (
            <SampleOpenings
              key={task.id + ":" + task.version}
              items={[task]}
              user={user}
              scanned={code.trim()}
              submit={submit}
              load={load}
              onResult={(state) => {
                scan("");
                report(state);
              }}
            />
          ))}
      </fieldset>
    </PhoneDesk>
  );
}
