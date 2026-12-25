import React, { useState } from "react";
import type {
  Plan,
  Shipment,
  Waiting,
} from "../../packages/contracts/fulfilment";
import { stamp } from "../../packages/ui/shared";
import { Scanner } from "./Scanner";
import { classNameFor, contents, bagStatus } from "./SchoolRecords";

export type Submit = (
  op: "receiveBag" | "sendBag" | "requestOpening" | "bulkPack",
  body: Record<string, unknown>,
  id?: string,
  saved?: () => void,
) => void;
const field = (data: FormData, key: string) =>
  String(data.get(key) ?? "").trim();
function Reference({ value = "" }: { value?: string }) {
  return (
    <label>
      {value ? "Receipt reference" : "Dispatch reference"}
      <input
        name="reference"
        defaultValue={value}
        maxLength={100}
        pattern={"[A-Za-z0-9_.\\-]+"}
        required
      />
    </label>
  );
}
function Seal({ arrival = false }: { arrival?: boolean }) {
  return (
    <>
      <label>
        Physical seal ID {arrival ? "on arrival" : "at dispatch"}
        <input name="seal" autoComplete="off" maxLength={100} required />
      </label>
      <label className="row">
        <input type="checkbox" required />I checked the correct bag and its
        intact physical seal.
      </label>
    </>
  );
}
export function Receipt({
  plans,
  rows,
  submit,
}: {
  plans: Plan[];
  rows: Shipment[];
  submit: Submit;
}) {
  const [raw, set] = useState("");
  const code = raw.trim();
  const incoming = rows.filter((t) => !t.received && t.bagId === code);
  const selected = incoming.length === 1 ? incoming[0] : null;
  const plan = selected && plans.find((p) => p.id === selected.recipeId);
  const prior = rows.find((t) => t.received && t.bagId === code);
  return (
    <section className="sf-panel stack">
      <div className="row">
        <h3 className="grow">Receive a sealed set</h3>
        <Scanner label="Scan delivery label" onCode={set} />
      </div>
      <label>
        Scan incoming bag
        <input
          autoComplete="off"
          placeholder="Bag QR or printed bag ID"
          value={raw}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      {code && !selected && (
        <p role="alert" className="note">
          {prior && !incoming.length
            ? "Already received · " + prior.receipt
            : "No single incoming bag matches these filters. Check the school, class and bag ID."}
        </p>
      )}
      {selected && plan && (
        <form
          className="stack"
          key={selected.id}
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            if (
              !confirm(
                "Receive one sealed set for " +
                  plan.school +
                  " · " +
                  classNameFor(plan) +
                  " at " +
                  selected.destination +
                  "?",
              )
            )
              return;
            submit(
              "receiveBag",
              {
                bagId: code,
                seal: field(f, "seal"),
                reference: field(f, "reference"),
                checked: true,
              },
              selected.id,
              () => set(""),
            );
          }}
        >
          <div className="sf-highlight">
            <b>
              {plan.school} · {classNameFor(plan)}
            </b>
            <p>{contents(plan)}</p>
            <p>
              {selected.reference} · {selected.origin} → {selected.destination}
            </p>
            <small>Due {stamp(selected.expectedAt)}</small>
          </div>
          {!selected.sealRequired && (
            <p className="note">
              Legacy shipment without a recorded dispatch seal. Follow the
              supervisor’s exception process.
            </p>
          )}
          <p>
            Keep damaged or mismatched bags aside. Leave them unreceived for
            investigation.
          </p>
          <Reference value={"IN-" + selected.id} />
          <Seal arrival />
          <button>Acknowledge bag</button>
        </form>
      )}
    </section>
  );
}
export function Pack({ plan, submit }: { plan: Plan; submit: Submit }) {
  const max = Math.min(50, plan.buildable);
  if (!plan.active)
    return (
      <p className="note">
        Archived booklist. Check the latest version before packing.
      </p>
    );
  if (!max)
    return (
      <p className="note">
        No full set can be built from loose stock here. Confirm incoming stock
        in Stock control.
      </p>
    );
  return (
    <form
      className="sf-panel stack"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget),
          form = e.currentTarget,
          quantity = Number(f.get("quantity"));
        if (
          !confirm(
            "Pack " +
              quantity +
              " sets for " +
              plan.school +
              " · " +
              classNameFor(plan) +
              "?",
          )
        )
          return;
        submit(
          "bulkPack",
          {
            plans: [{ recipeId: plan.id, quantity }],
            reason: field(f, "reason"),
            checked: true,
          },
          undefined,
          () => form.reset(),
        );
      }}
    >
      <h3>Pack this class</h3>
      <p>{contents(plan)}</p>
      <div className="sf-pair">
        <label>
          Number of sets
          <input name="quantity" type="number" min="1" max={max} required />
        </label>
        <label>
          Batch reference or reason
          <input name="reason" minLength={3} maxLength={300} required />
        </label>
      </div>
      <small>
        Up to {max} sets in this batch. Other classes may use the same loose
        stock.
      </small>
      <label className="row">
        <input type="checkbox" required />I checked the editions and quantities
        against this booklist.
      </label>
      <button>Pack and assign labels</button>
    </form>
  );
}
export function Dispatch({
  waiting,
  destinations,
  user,
  now,
  submit,
}: {
  waiting: Waiting[];
  destinations: string[];
  user: string;
  now: number;
  submit: Submit;
}) {
  const [code, set] = useState("");
  const bag = waiting.find((x) => x.id === code.trim());
  return (
    <section className="sf-panel stack">
      <div className="row">
        <h3 className="grow">Dispatch a sealed set</h3>
        <Scanner label="Scan bag for dispatch" onCode={set} />
      </div>
      <label>
        Outgoing bag ID
        <input
          autoComplete="off"
          value={code}
          onChange={(e) => set(e.target.value)}
          placeholder="Scan or enter this class’s bag ID"
        />
      </label>
      {code && !bag && (
        <p className="note">
          No matching bag at this station for the selected class.
        </p>
      )}
      {bag && (
        <div key={bag.id} className="stack">
          <strong>
            {bagStatus(bag)} · {bag.site}{" "}
            {bag.destination && " → " + bag.destination}
          </strong>
          {bag.reserved ? (
            <p>Complete or release the reservation before proceeding.</p>
          ) : bag.check === "PENDING" || bag.check === "INVESTIGATE" ? (
            <p>
              Independent {bag.stage === "PACK" ? "batch" : "dispatch"} check
              required in Stock control. Keep this bag aside.
            </p>
          ) : bag.check === "PASSED" ? (
            bag.requester !== user ? (
              <p>Only the original requester can dispatch this bag.</p>
            ) : !bag.validUntil || Date.parse(bag.validUntil) <= now ? (
              <p className="note">
                The dispatch check expired. Cancel the opening in Stock control
                and request another check.
              </p>
            ) : (
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  const expectedAt = new Date(
                    field(f, "eta") + ":00+05:30",
                  ).toISOString();
                  if (
                    !confirm(
                      "Dispatch this sealed bag to " + bag.destination + "?",
                    )
                  )
                    return;
                  submit(
                    "sendBag",
                    {
                      bagId: bag.id,
                      seal: field(f, "seal"),
                      reference: field(f, "reference"),
                      destination: bag.destination,
                      expectedAt,
                      checked: true,
                    },
                    undefined,
                    () => set(""),
                  );
                }}
              >
                <small>Check expires {stamp(bag.validUntil)}</small>
                <Reference />
                <label>
                  Expected arrival (IST)
                  <input type="datetime-local" name="eta" required />
                </label>
                <Seal />
                <button>Dispatch bag</button>
              </form>
            )
          ) : (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                const destination = field(
                  new FormData(e.currentTarget),
                  "destination",
                );
                submit("requestOpening", { bagId: bag.id, destination });
              }}
            >
              <label>
                Receiving location
                <select name="destination" required defaultValue="">
                  <option value="">Choose school receiving point</option>
                  {destinations.map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              <p>
                Verify the receiving location against the order. A different
                staff member must inspect and reseal this bag before dispatch.
              </p>
              <button>Request dispatch check</button>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
