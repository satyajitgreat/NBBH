import { requireExplicitAction, resetVerification } from "./explicitAction";
import React, { useEffect, useState } from "react";
import { call } from "../../packages/api-client/browser";
import { useDeskPosting } from "./useDeskPosting";
import { money, paise, stamp } from "../../packages/ui/shared";

type Proposal = {
  id: string;
  code: string;
  name: string;
  commissionBps: number;
  expensePaise: number;
  proposer: string;
  reason: string;
  created: string;
  reviewer: string | null;
  approved: boolean | null;
  reviewNote: string | null;
  decided: string | null;
};
type School = {
  id: string;
  active: boolean;
  version: number;
  lists: number;
  missing: string[];
  packing: boolean;
  receiving: string[];
};
type Registry = { requests: Proposal[]; schools: School[] };
const guidance: Record<string, string> = {
  INVALID_SCHOOL_NAME:
    "Enter the full school name, including the campus where needed.",
  DUPLICATE_SCHOOL:
    "A school or pending proposal already uses that name or code.",
  RESERVED_LOCATION:
    "Choose a school code distinct from the shop, warehouse and guest accounts.",
  LOCATION_IN_USE:
    "That location already has staff, invitations or stock. Use a different code.",
  SCHOOL_NOT_READY:
    "Refresh and check the booklists and assigned staff before opening intake.",
  ALREADY_REVIEWED:
    "This school was already reviewed. Refresh to see the decision.",
  STALE_VERSION:
    "Someone changed intake. Refresh and check its current status.",
};
const terms = (p: Pick<Proposal, "commissionBps" | "expensePaise">) =>
  (p.commissionBps / 100).toFixed(2) +
  "% on books · " +
  money(p.expensePaise) +
  " per family order";
const ready = (s: School) => s.lists > 0 && !s.missing.length;
const status = (s: School) =>
  !s.active ? "Intake paused" : ready(s) ? "Intake open" : "Intake blocked";
function Evidence({ p }: { p: Proposal }) {
  return (
    <>
      <h3>
        {p.name} · {p.code}
      </h3>
      <strong>{terms(p)}</strong>
      <p>{p.reason}</p>
      <small>
        Proposed by {p.proposer} · {stamp(p.created)}
      </small>
      {p.decided && (
        <p>
          {p.approved
            ? "Approved"
            : p.proposer === p.reviewer
              ? "Withdrawn"
              : "Declined"}{" "}
          by {p.reviewer} · {stamp(p.decided)} · {p.reviewNote}
        </p>
      )}
    </>
  );
}

export function SchoolSetup({
  user,
  navigate,
}: {
  user: string;
  navigate: (page: string) => void;
}) {
  const {
    run,
    feedback,
    busy,
    pending: uncertain,
    locked,
    refresh: refreshDesk,
    submit: perform,
  } = useDeskPosting("school");
  const [data, set] = useState<Registry>(),
    [message, notify] = useState("");
  const [adding, show] = useState(false),
    [search, find] = useState("");
  const refresh = async () => set(await call("schoolSetup"));
  useEffect(() => {
    void run(refresh);
  }, []);
  const pending = data?.requests.filter((p) => p.approved === null) ?? [];
  const history = data?.requests.filter((p) => p.approved !== null) ?? [];
  const approved = new Map(
    history.filter((p) => p.approved).map((p) => [p.code, p]),
  );
  const schools =
    data?.schools.filter((s) =>
      (s.id + " " + approved.get(s.id)?.name)
        .toLocaleLowerCase()
        .includes(search.trim().toLocaleLowerCase()),
    ) ?? [];
  const submit = (form: HTMLFormElement, row?: Proposal | School) => {
    const fields = new FormData(form);
    const value = (key: string) => String(fields.get(key) ?? "").trim();
    perform(() => {
      notify("");
      const reason = value("reason");
      if (reason.length < 3)
        throw Error("Give a reason of at least three characters.");
      const send = (
        op: "proposeSchool" | "decideSchool" | "eventSwitch",
        body: unknown,
        message: string,
        version?: number,
      ) => ({
        op,
        body,
        id: row?.id,
        version,
        saved: () => {
          if (op === "proposeSchool") show(false);
          if (op === "decideSchool") find("");
          form.reset();
          notify(message);
        },
        read: refresh,
        rejected: async (code: string) => {
          if (guidance[code]) throw Error(guidance[code]);
        },
      });
      if (!row) {
        const rate = value("commission");
        if (!/^\d{1,3}(\.\d{1,2})?$/.test(rate) || Number(rate) > 100)
          throw Error(
            "Enter a percentage between 0 and 100 with up to two decimal places.",
          );
        const proposal = {
          code: value("code").toUpperCase(),
          name: value("name"),
          commissionBps: paise(rate),
          expensePaise: paise(value("expense")),
          reason,
          checked: true,
        };
        if (proposal.name.length < 2) throw Error(guidance.INVALID_SCHOOL_NAME);
        if (
          !confirm(
            "Submit " +
              proposal.name +
              " (" +
              proposal.code +
              ") for review?\n" +
              terms(proposal),
          )
        )
          return;
        return send(
          "proposeSchool",
          proposal,
          "Sent to the review queue. A different administrator must approve this school.",
        );
      } else if ("active" in row) {
        const action = row.active ? "Pause" : "Open";
        if (!confirm(action + " family ordering for " + row.id + "?")) return;
        return send(
          "eventSwitch",
          { active: !row.active, reason },
          row.id + (row.active ? " is paused." : " is open for family orders."),
          row.version,
        );
      } else {
        const approve = value("decision") === "approve";
        if (
          !confirm(
            (approve
              ? "Approve with family ordering paused"
              : "Close without registering") +
              " · " +
              row.name +
              " (" +
              row.code +
              ")?\n" +
              terms(row),
          )
        )
          return;
        return send(
          "decideSchool",
          { approve, reason, checked: true },
          approve
            ? "School registered. Publish its first booklist in Booklists."
            : "Proposal closed.",
        );
      }
    });
  };
  return (
    <fieldset className="stack" disabled={busy}>
      <div className="row">
        <h2>School setup</h2>
        <div className="actions">
          <button
            className="light"
            disabled={uncertain}
            onClick={() => refreshDesk(refresh)}
          >
            Refresh
          </button>
          <button
            disabled={locked}
            onClick={() => {
              show(!adding);
              notify("");
            }}
          >
            {adding ? "Cancel setup" : "Add school"}
          </button>
        </div>
      </div>
      <p>
        Register a school, publish its booklists and assign staff. Bulk
        deliveries can start while family ordering is paused.
      </p>
      {feedback}
      <fieldset className="stack" disabled={locked}>
        {message && (
          <p className="status" role="status">
            {message}
          </p>
        )}
        {adding && (
          <form
            className="box"
            onKeyDown={requireExplicitAction}
            onChange={resetVerification}
            onSubmit={(e) => {
              e.preventDefault();
              submit(e.currentTarget);
            }}
          >
            <h3>New school</h3>
            <div className="tiles">
              <label>
                School name
                <input required name="name" minLength={2} maxLength={140} />
              </label>
              <label>
                Permanent school code
                <input
                  name="code"
                  required
                  pattern="[A-Za-z][A-Za-z0-9\-]{1,29}"
                  maxLength={30}
                  placeholder="BHS-5"
                />
              </label>
            </div>
            <small>
              Use a unique code starting with a letter. Include 2–30 letters,
              digits or hyphens. Invitations and stock will use this code in
              capitals.
            </small>
            <div className="tiles">
              <label>
                Commission on books (%)
                <input required name="commission" inputMode="decimal" />
              </label>
              <label>
                Expense per order (₹)
                <input required name="expense" inputMode="decimal" />
              </label>
            </div>
            <p>
              Enter zero where agreed. Commission applies to books collected.
              The fixed expense posts only on the first collection.
            </p>
            <label>
              Agreement reference or reason
              <input required name="reason" minLength={3} maxLength={300} />
            </label>
            <label className="actions">
              <input required type="checkbox" />I checked the campus, school
              code and terms against the agreement.
            </label>
            <button>Submit for independent review</button>
          </form>
        )}
        {data && (
          <>
            <h3>Awaiting review · {pending.length}</h3>
            {!pending.length && (
              <p className="muted">No school proposals to review.</p>
            )}
            {pending.map((p) => (
              <form
                key={p.id}
                className="box"
                onKeyDown={requireExplicitAction}
                onChange={resetVerification}
                onSubmit={(e) => {
                  e.preventDefault();
                  submit(e.currentTarget, p);
                }}
              >
                <Evidence p={p} />
                {p.proposer === user ? (
                  <p>
                    Another administrator must approve this proposal. You can
                    withdraw it.
                  </p>
                ) : (
                  <label>
                    Decision
                    <select name="decision" required defaultValue="">
                      <option value="">Choose a decision</option>
                      <option value="approve">
                        Approve with intake paused
                      </option>
                      <option value="decline">Decline</option>
                    </select>
                  </label>
                )}
                <label>
                  Review note
                  <input required name="reason" minLength={3} maxLength={300} />
                </label>
                <label className="actions">
                  <input required type="checkbox" />I checked this proposal and
                  the terms.
                </label>
                <button>
                  {p.proposer === user
                    ? "Withdraw proposal"
                    : "Record decision"}
                </button>
              </form>
            ))}
            <h3>Registered here · {data.schools.length}</h3>
            {!!data.schools.length && (
              <label>
                Find a school
                <input
                  type="search"
                  placeholder="Name or code"
                  value={search}
                  onChange={(e) => find(e.target.value)}
                />
              </label>
            )}
            {!schools.length && (
              <p className="muted">
                {data.schools.length
                  ? "No schools match this search."
                  : "Approved schools will appear here. Manage existing school intake in Stock control."}
              </p>
            )}
            {schools.map((s) => {
              const p = approved.get(s.id);
              return (
                <details key={s.id} className="box">
                  <summary>
                    {p?.name} · {s.id} · {status(s)}
                  </summary>
                  <div className="stack">
                    {p && <small>{terms(p)}</small>}
                    <div className="tiles">
                      <div>
                        <b>Booklists</b>
                        <p>{s.lists} published</p>
                      </div>
                      <div>
                        <b>Family orders</b>
                        <p>
                          {s.missing.length
                            ? "Assign " + s.missing.join(", ")
                            : "All three roles assigned"}
                        </p>
                      </div>
                      <div>
                        <b>Bulk delivery</b>
                        <p>
                          {s.packing
                            ? "Packing staffed"
                            : "Assign WAREHOUSE at " + s.id}
                        </p>
                        <p>
                          {s.receiving.length
                            ? "Receive at " + s.receiving.join(", ")
                            : "No staffed receiving point"}
                        </p>
                      </div>
                    </div>
                    {!ready(s) && (
                      <p className="note">
                        Families cannot order until a booklist is published and
                        all three roles are staffed at {s.id}.
                        {s.active
                          ? " Intake resumes automatically when these checks pass unless you pause it."
                          : ""}
                      </p>
                    )}
                    {(ready(s) || s.active) && (
                      <form onKeyDown={requireExplicitAction}
                        key={s.version}
                        onSubmit={(e) => {
                          e.preventDefault();
                          submit(e.currentTarget, s);
                        }}
                      >
                        <label>
                          Intake reason
                          <input
                            name="reason"
                            required
                            minLength={3}
                            maxLength={300}
                          />
                        </label>
                        <button>
                          {s.active
                            ? "Pause family orders"
                            : "Open family orders"}
                        </button>
                      </form>
                    )}
                  </div>
                </details>
              );
            })}
            <div className="actions">
              {[
                "Booklists",
                "Staff access",
                "Packing & dispatch",
                "Stock control",
              ].map((page) => (
                <button
                  className="light"
                  key={page}
                  onClick={() => navigate(page)}
                >
                  {page}
                </button>
              ))}
            </div>
            {!!history.length && (
              <details className="box">
                <summary>Decision history · {history.length}</summary>
                {history.map((p) => (
                  <div key={p.id} className="stack line">
                    <Evidence p={p} />
                  </div>
                ))}
              </details>
            )}
          </>
        )}
      </fieldset>
    </fieldset>
  );
}
