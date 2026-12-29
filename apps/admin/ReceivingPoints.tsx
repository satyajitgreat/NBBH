import { requireExplicitAction, resetVerification } from "./explicitAction";
import React, { useState } from "react";
import { call } from "../../packages/api-client";
import { stamp, useTask } from "../../packages/ui/shared";

type School = {
  id: string;
  name: string;
  routeId: string | null;
  destinations: string[];
};
type Request = {
  id: string;
  school: string;
  destinations: string[];
  reason: string;
  proposer: string;
  created: string;
  reviewer: string | null;
  approved: boolean | null;
  reviewNote: string | null;
  decided: string | null;
};
type Data = {
  sites: string[];
  schools: School[];
  requests: Request[];
  requireApproval: boolean;
};
const names = (locations: string[]) =>
  locations.join(", ") || "Dispatch paused";
const guidance: Record<string, string> = {
  RECEIPT_OR_REPLACEMENT_PENDING:
    "A delivery or replacement is outstanding. Keep its receiving point until it is acknowledged.",
  INVALID_RECEIVING_POINT:
    "Each destination needs active receiving staff at a separate location.",
  ROUTE_UNCHANGED:
    "Choose a different set of receiving points before submitting.",
  STALE_ROUTE:
    "Another administrator updated this school. Refresh and check the latest receiving points.",
  REVIEW_PENDING: "A proposal for this school is already waiting for review.",
  ALREADY_REVIEWED:
    "This proposal has already been reviewed. Refresh to see the decision.",
};

export function ReceivingPoints({ user }: { user: string }) {
  const [data, set] = useState<Data>(),
    [id, choose] = useState(""),
    [notice, say] = useState("");
  const { run, busy, alert } = useTask();
  const refresh = async () => {
    try {
      set(await call("schoolRoutes"));
    } catch (error) {
      set(undefined);
      throw error;
    }
  };
  const current = data?.schools.find((s) => s.id === id);
  const history = data?.requests.filter((r) => r.school === id) ?? [];
  const pending = history.find((r) => r.approved === null);
  const queue = data?.requests.filter((r) => r.approved === null) ?? [];
  const visibleSites = data?.sites.filter((x) => x !== id) ?? [];
  const update = (form: HTMLFormElement, request?: Request) => {
    if (!current) return;
    const fields = new FormData(form);
    const reason = String(fields.get("reason") ?? "").trim();
    const destinations = fields.getAll("destination").map(String);
    const approve = fields.get("decision") === "approve";
    run(async () => {
      say("");
      const confirmText = request
        ? approve
          ? "Approve " + names(request.destinations)
          : "Close this proposal without changing the current route"
        : destinations.length
          ? "Propose " + names(destinations)
          : "Propose pausing all school dispatches";
      if (!confirm(confirmText + " for " + current.name + " (" + id + ")?"))
        return;
      const intent = JSON.stringify([id, current.routeId, request?.id, destinations, approve, reason]);
      if (form.dataset.intent !== intent) {
        form.dataset.intent = intent;
        form.dataset.key = crypto.randomUUID();
      }
      const key = form.dataset.key;
      try {
        const result = request
          ? await call("decideSchoolRoute", {
              key,
              id: request.id,
              body: { approve, reason, checked: true },
            })
          : await call("proposeSchoolRoute", {
              key,
              body: {
                school: id,
                previous: current.routeId,
                destinations,
                checked: true,
                reason,
              },
            });
        delete form.dataset.intent;
        form.reset();
        say(
          result.status === "PENDING"
            ? "Submitted for review by another administrator."
            : result.status === "APPROVED"
              ? "Approved receiving points updated."
              : "Proposal closed. Existing receiving points remain in effect.",
        );
        await refresh();
      } catch (e: any) {
        if (guidance[e.code]) throw Error(guidance[e.code]);
        throw e;
      }
    });
  };
  return (
    <details
      className="sf-panel no-print"
      onToggle={(e) => {
        if (e.currentTarget.open && !data) void run(refresh);
      }}
    >
      <summary>School receiving points</summary>
      <fieldset className="stack" disabled={busy}>
        <p>
          Choose the staffed locations authorised to receive bags from each
          school’s packing station. A different administrator must approve any
          change.
        </p>
        <button type="button" className="light" onClick={() => run(refresh)}>
          Refresh receiving points
        </button>
        {alert}
        {notice && (
          <p className="status" role="status">
            {notice}
          </p>
        )}
        {data && (
          <>
            {!!queue.length && (
              <div className="row">
                <b>Waiting for review</b>
                {queue.map((r) => (
                  <button
                    type="button"
                    key={r.id}
                    className="light"
                    onClick={() => {
                      choose(r.school);
                      say("");
                    }}
                  >
                    {r.school} · {r.proposer}
                  </button>
                ))}
              </div>
            )}
            <label>
              School packing station
              <select
                value={id}
                onChange={(e) => {
                  choose(e.target.value);
                  say("");
                }}
              >
                <option value="">Choose a school</option>
                {data.schools.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.id}
                  </option>
                ))}
              </select>
            </label>
            {current && (
              <div
                className="stack"
                key={JSON.stringify([current.id, pending?.id, current.routeId, visibleSites])}
              >
                <div className="sf-highlight">
                  <b>
                    {current.name} · {current.id}
                  </b>
                  <p>
                    {current.routeId
                      ? "Approved locations · " + names(current.destinations)
                      : data.requireApproval
                        ? "Dispatch is blocked until receiving points are approved."
                        : "Training only · No approved locations yet. All other staffed locations are available until the first approval."}
                  </p>
                  {current.destinations.some(
                    (x) => !visibleSites.includes(x),
                  ) && (
                    <p className="note">
                      An approved site has no active receiver. Check staffing
                      before updating the list.
                    </p>
                  )}
                </div>
                {pending ? (
                  <form onKeyDown={requireExplicitAction} onChange={resetVerification}
                    className="stack"
                    onSubmit={(e) => {
                      e.preventDefault();
                      update(e.currentTarget, pending);
                    }}
                  >
                    <b>Proposed · {names(pending.destinations)}</b>
                    <p>
                      {pending.proposer} · {stamp(pending.created)} ·{" "}
                      {pending.reason}
                    </p>
                    {pending.proposer === user ? (
                      <p>
                        Another administrator must approve this request. You can
                        withdraw it.
                      </p>
                    ) : (
                      <label>
                        Decision
                        <select name="decision" required defaultValue="">
                          <option value="">Choose decision</option>
                          <option value="approve">Approve proposed list</option>
                          <option value="decline">Decline proposal</option>
                        </select>
                      </label>
                    )}
                    <label>
                      Reason for decision
                      <input
                        name="reason"
                        required
                        minLength={3}
                        maxLength={300}
                      />
                    </label>
                    <label>
                      <input type="checkbox" required /> I checked this decision
                      against the school instructions.
                    </label>
                    <button>
                      {pending.proposer === user
                        ? "Withdraw proposal"
                        : "Record route decision"}
                    </button>
                  </form>
                ) : (
                  <form onKeyDown={requireExplicitAction} onChange={resetVerification}
                    className="stack"
                    onSubmit={(e) => {
                      e.preventDefault();
                      update(e.currentTarget);
                    }}
                  >
                    <b>Receiving locations</b>
                    {visibleSites.map((site) => (
                      <label key={site}>
                        <input
                          type="checkbox"
                          name="destination"
                          value={site}
                          defaultChecked={current.destinations.includes(site)}
                        />{" "}
                        {site}
                      </label>
                    ))}
                    <small>
                      Choose every permitted location. An empty list pauses new
                      dispatches after approval.
                    </small>
                    <label>
                      School instruction or reference
                      <input
                        name="reason"
                        required
                        minLength={3}
                        maxLength={300}
                      />
                    </label>
                    <label>
                      <input type="checkbox" required /> I verified the school
                      and receiving locations.
                    </label>
                    <button>Submit receiving points for review</button>
                  </form>
                )}
                {history.some((r) => r.approved !== null) && (
                  <details>
                    <summary>Previous receiving point decisions</summary>
                    {history
                      .filter((r) => r.approved !== null)
                      .map((r) => (
                        <article className="line stack" key={r.id}>
                          <b>
                            {r.approved
                              ? "Approved"
                              : r.reviewer === r.proposer
                                ? "Withdrawn"
                                : "Declined"}{" "}
                            · {names(r.destinations)}
                          </b>
                          <small>
                            {r.proposer} · {stamp(r.created)} · {r.reason}
                          </small>
                          <small>
                            {r.reviewer} · {stamp(r.decided!)} · {r.reviewNote}
                          </small>
                        </article>
                      ))}
                  </details>
                )}
              </div>
            )}
          </>
        )}
      </fieldset>
    </details>
  );
}
