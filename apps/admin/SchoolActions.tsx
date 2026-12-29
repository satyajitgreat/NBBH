import { requireExplicitAction, resetVerification } from "./explicitAction";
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
function Seal({
  arrival = false,
  replacementFor,
  bagId,
}: {
  arrival?: boolean;
  replacementFor?: string | null;
  bagId: string;
}) {
  const [seal, enter] = useState("");
  const [checked, verify] = useState(false);
  const change = (value: string) => {
    verify(false);
    enter(value);
  };
  const reused = seal.trim().toUpperCase() === bagId.toUpperCase();
  return (
    <>
      <label>
        Physical seal ID {arrival ? "on arrival" : "at dispatch"}
        <input
          name="seal"
          autoComplete="off"
          autoCapitalize="characters"
          value={seal}
          onChange={(e) => change(e.target.value)}
          pattern={"[A-Za-z0-9_.\\-]+"}
          maxLength={100}
          required
        />
      </label>
      <div className="row">
        <Scanner
          label="Scan seal QR"
          photoLabel="Seal photo"
          onStart={() => change("")}
          onCode={change}
        />
      </div>
      {reused && (
        <p role="alert" className="note">
          That is the bag ID. Check the separate seal number.
        </p>
      )}
      <label className="row">
        <input
          type="checkbox"
          required
          checked={checked}
          onChange={(e) => verify(!reused && !!seal.trim() && e.target.checked)}
        />
        I checked the correct bag and its intact physical seal.
      </label>
      {replacementFor && (
        <label className="row" key={seal}>
          <input type="checkbox" required name="complete" />
          I counted every title in the replacement for {replacementFor} against this booklist.
        </label>
      )}
    </>
  );
}
export function Receipt({
  plans,
  rows,
  submit,
  onBegin,
  onProblem,
}: {
  plans: Plan[];
  rows: Shipment[];
  submit: Submit;
  onBegin?: () => void;
  onProblem?: (bag:string)=>void;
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
        <Scanner
          label="Scan delivery label"
          photoLabel="Delivery QR photo"
          onStart={() => {
            onBegin?.();
            set("");
          }}
          onCode={set}
        />
      </div>
      <label>
        Scan incoming bag
        <input
          autoComplete="off"
          placeholder="Bag QR or printed bag ID"
          value={raw}
          onChange={(e) => {
            onBegin?.();
            set(e.target.value);
          }}
        />
      </label>
      {code && !selected && (
        <p role="alert" className="note">
          {prior && !incoming.length
            ? "Already received · " + prior.receipt
            : "No single incoming bag matches these filters. Check the school, class and bag ID."}
        </p>
      )}
      {code && onProblem && (!prior || selected) && (
        <button type="button" className="light" onClick={()=>onProblem(code)}>Report a delivery problem</button>
      )}
      {selected && plan && (
        <form
          className="stack"
          key={selected.id}
          onKeyDown={requireExplicitAction}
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
                ...(selected.replacementFor ? {contentsChecked: f.has("complete")} : {}),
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
          {!selected.sealRequired || !selected.verified ? (
            <p className="note">
              Dispatch seal evidence is missing. Hold this bag and contact a
              supervisor.
            </p>
          ) : (
            <>
              <p>
                Keep damaged or mismatched bags aside. Leave them unreceived for
                investigation.
              </p>
              <Reference value={"IN-" + selected.id} />
              <Seal arrival bagId={code} replacementFor={selected.replacementFor} />
              <button>Acknowledge bag</button>
            </>
          )}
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
      onKeyDown={requireExplicitAction}
      onChange={resetVerification}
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
  plans,
  destinations,
  routeState,
  user,
  now,
  submit,
  onBegin,
}: {
  waiting: Waiting[];
  plans: Plan[];
  destinations: string[];
  routeState?: string;
  user: string;
  now: number;
  submit: Submit;
  onBegin?: () => void;
}) {
  const [code, set] = useState("");
  const bag = waiting.find((x) => x.id === code.trim());
  const plan = bag && plans.find((p) => p.id === bag.recipeId);
  const available = destinations.filter(x => !bag?.replacementDestination || x === bag.replacementDestination);
  return (
    <section className="sf-panel stack">
      <div className="row">
        <h3 className="grow">Dispatch a sealed set</h3>
        <Scanner
          label="Scan bag for dispatch"
          photoLabel="Bag QR photo"
          onStart={() => {
            onBegin?.();
            set("");
          }}
          onCode={set}
        />
      </div>
      <label>
        Outgoing bag ID
        <input
          autoComplete="off"
          value={code}
          onChange={(e) => {
            onBegin?.();
            set(e.target.value);
          }}
          placeholder="Scan or enter this class’s bag ID"
        />
      </label>
      {code && (!bag || !plan) && (
        <p className="note">
          No matching bag at this station for the selected class.
        </p>
      )}
      {bag && plan && (
        <div key={bag.id} className="stack">
          <div className="sf-highlight">
            <b>
              {plan.school} · {classNameFor(plan)}
            </b>
            <p>{contents(plan)}</p>
          </div>
          <strong>
            {bagStatus(bag)} · {bag.site}{" "}
            {bag.destination && " → " + bag.destination}
          </strong>
          {routeState === "TRAINING" && (
            <p className="note">Training only · No receiving points have been approved for this school yet.</p>
          )}
          {bag.reserved ? (
            <p>Complete or release the reservation before proceeding.</p>
          ) : !available.length || (bag.destination && !available.includes(bag.destination)) ? (
            <p className="note">Dispatch paused. Ask an administrator to check the school’s receiving points and staffing. Cancel any outdated dispatch check in Stock control.</p>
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
                key={JSON.stringify([bag.destination, bag.validUntil])}
                onKeyDown={requireExplicitAction}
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
                <Seal bagId={bag.id} />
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
                <select key={JSON.stringify(available)} name="destination" required defaultValue={bag.replacementDestination??""}>
                  <option value="">Choose school receiving point</option>
                  {available.map((x) => (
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
