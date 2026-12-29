import React, { useState } from "react";
import { call } from "../../packages/api-client";
import { money, useTask } from "../../packages/ui/shared";
export function ClaimDesk({user}: {user: string}) {
  const [rows, set] = useState<any[]>(),
    [search, filter] = useState(""),
    [closed, history] = useState(false);
  const { run, busy, alert } = useTask();
  async function load() {
    set((await call("claimDesk")).items);
  }
  const visible = rows?.filter(
    (x) =>
      (closed || !x.approved) &&
      [x.id, x.reference, x.uid, x.loc, x.proof]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  return (
    <details className="box">
      <summary data-guide="claimDesk">Unverified counter UPI reports</summary>
      <p>
        These reports cannot authorize pickup or a sale. Check the bank
        independently. Keep unclear payments open. Record a return only after
        verifying that the customer received the money outside the ERP.
      </p>
      <fieldset className="stack" disabled={busy}>
        <button onClick={() => run(load)}>Refresh UPI reports</button>
        {alert}
        <label>
          Find transaction, employee or location
          <input value={search} onChange={(e) => filter(e.target.value)} />
        </label>
        <label>
          <input
            type="checkbox"
            checked={closed}
            onChange={(e) => history(e.target.checked)}
          />{" "}
          Include resolved reports
        </label>
        {rows && (
          <p>
            {rows.filter((x) => !x.approved).length} open reports ·{" "}
            {visible?.length} shown
          </p>
        )}
        {visible?.map((x) => (
          <section className="box" key={x.id + x.version}>
            <h3>
              {x.reference} · {money(x.amountPaise)} ·{" "}
              {x.approved
                ? "Resolved"
                : x.finding && x.approved === null
                  ? "Awaiting review"
                  : "Unverified"}
            </h3>
            <p>
              {x.loc} · {x.uid} ·{" "}
              {new Date(x.observed).toLocaleString("en-IN", {
                timeZone: "Asia/Kolkata",
              })}{" "}
              IST · Report {x.id}
            </p>
            {x.reports > 1 && (
              <strong>
                {x.reports} reports share this transaction number. Check all
                amounts before deciding.
              </strong>
            )}
            {x.history.map((r: any) => (
              <p key={r.revision}>
                {r.action} · {r.proof} · {r.maker} · {r.reason} · Declined by{" "}
                {r.reviewer} · {r.decision}
              </p>
            ))}
            {x.finding && x.approved !== false && (
              <p>
                {x.action} {x.related} · {x.maker} · {x.proof} · {x.reason} ·{" "}
                {x.reviewer} {x.decision}
              </p>
            )}
            {x.finding && x.approved === null && x.maker === user ? (
              <p>A different administrator must review your finding.</p>
            ) : x.finding && x.approved === null ? (
              <div>
                {[true, false].map((approve) => (
                  <button
                    key={String(approve)}
                    onClick={() => {
                      const reason = prompt(
                        "Independent evidence and decision",
                      );
                      if (reason)
                        run(async () => {
                          await call("decideClaim", {
                            id: x.id,
                            version: x.version,
                            body: { approve, reason },
                          });
                          await load();
                        });
                    }}
                  >
                    {approve
                      ? "Confirm report resolution"
                      : "Decline report resolution"}
                  </button>
                ))}
              </div>
            ) : (
              !x.approved && (
                <form
                  className="stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    const action = f.get("action");
                    run(async () => {
                      await call("proposeClaim", {
                        id: x.id,
                        version: x.version,
                        body: {
                          proof: f.get("proof"),
                          reason: f.get("reason"),
                          action,
                          ...(action === "DUPLICATE"
                            ? { related: f.get("related") }
                            : {}),
                        },
                      });
                      await load();
                    });
                  }}
                >
                  <label>
                    Verified outcome
                    <select aria-label="Verified outcome" name="action" required defaultValue="">
                      <option value="">Choose outcome</option>
                      <option value="NO_DEBIT">No debit</option>
                      <option value="RETURNED">
                        Money returned externally
                      </option>
                      <option value="DUPLICATE">Repeated report</option>
                    </select>
                  </label>
                  <label>
                    Original resolved report for a repeat
                    <select name="related">
                      <option value="">None</option>
                      {rows
                        ?.filter(
                          (y) =>
                            y.reference === x.reference &&
                            y.amountPaise === x.amountPaise &&
                            y.approved &&
                            y.action !== "DUPLICATE",
                        )
                        .map((y) => (
                          <option key={y.id} value={y.id}>
                            {y.id} · {y.action}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Independent evidence reference
                    <input name="proof" required maxLength={100} />
                  </label>
                  <label>
                    Report finding
                    <input
                      name="reason"
                      minLength={3}
                      maxLength={300}
                      required
                    />
                  </label>
                  <button>Submit report for review</button>
                </form>
              )
            )}
          </section>
        ))}
      </fieldset>
    </details>
  );
}
