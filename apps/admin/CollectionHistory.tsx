import { requireExplicitAction } from "./explicitAction";
import { PublisherAmounts, publisherAmounts } from "./RouteAgreements";
import React, { useState } from "react";
import { call } from "../../packages/api-client/browser";
import { money, paise } from "../../packages/ui/shared";
import { useDeskPosting } from "./useDeskPosting";
export function CollectionHistory({
  user,
  party,
  refresh,
}: {
  user: string;
  party: string;
  refresh: () => Promise<void>;
}) {
  const [data, set] = useState<any>();
  const {
    busy,
    locked,
    pending,
    submit,
    feedback,
    refresh: reload,
  } = useDeskPosting("collection");
  const load = async () => set(await call("collectionDesk"));
  async function sync() {
    await refresh();
    await load();
  }
  function update(
    op:
      | "resolveRoute"
      | "reverseCollection"
      | "declineCollection"
      | "reviewCollectionReversal",
    row: any,
    body: () => unknown,
    saved = () => {},
  ) {
    submit(() => ({
      op,
      id: row.id,
      version: row.version,
      body: body(),
      saved,
      read: sync,
      async rejected(code) {
        if (
          [
            "STALE_VERSION",
            "REVERSE_REMITTANCE_FIRST",
            "OVER_REVERSAL",
            "OVER_PUBLISHER_REVERSAL",
          ].includes(code)
        )
          await sync();
      },
    }));
  }
  const items = (data?.items ?? []).filter(
    (x: any) => !party || x.debtor === party,
  );
  const references = new Set(items.map((x: any) => x.reference));
  return (
    <details
      className="box"
      onToggle={(e) => {
        if (e.target === e.currentTarget && e.currentTarget.open && !locked)
          reload(load);
      }}
    >
      <summary>Collection history and reversals</summary>
      {feedback}
      <button disabled={busy || pending} onClick={() => reload(load)}>
        Refresh collections
      </button>
      <fieldset onKeyDown={requireExplicitAction} disabled={busy || locked} className="stack">
        <p>
          Decline an unverified instrument or document an actual reversal. For
          money already remitted, reverse the remittance first. Approval records
          a journal only. It does not send funds.
        </p>
        {data && !items.length && (
          <p>No collection records for this selection.</p>
        )}
        {data?.disputes
          .filter((d: any) => !party || d.debtor === party)
          .map((d: any) => (
            <article className="box" key={d.id}>
              <strong>
                {d.reference} · {d.invoice} ·{" "}
                {d.reviewer ? "Resolved" : "Settlement held"}
              </strong>
              <p>
                {d.debtor} · {d.maker} · {d.reason} · {d.proof}
              </p>
              {d.reviewer ? (
                <p>
                  {d.reviewer} · {d.decision} · {d.evidence}
                </p>
              ) : (
                d.maker !== user && (
                  <form
                    className="row"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const body = Object.fromEntries(
                        new FormData(e.currentTarget),
                      );
                      update("resolveRoute", d, () => body);
                    }}
                  >
                    <label>
                      Findings for {d.reference}
                      <input name="reason" required minLength={3} />
                    </label>
                    <label>
                      Resolution proof
                      <input required name="proof" />
                    </label>
                    <button>Resolve {d.reference}</button>
                  </form>
                )
              )}
            </article>
          ))}
        {data?.changes
          .filter((r: any) => references.has(r.original))
          .map((r: any) => (
            <article className="box" key={r.id}>
              <strong>
                {r.reference} · {r.state} · {money(r.amount)}
              </strong>
              <p>
                {r.invoice} · {r.kind} · Original {r.original} · Proof {r.proof}{" "}
                {r.allocations
                  .map((p: any) => p.publisher + " " + money(p.amountPaise))
                  .join(", ")}
              </p>
              <p>
                {r.maker} · {r.reason}{" "}
                {r.reviewer && " · " + r.reviewer + " · " + r.decision}{" "}
                {r.journal && " · Journal #" + r.journal}
              </p>
              {r.state === "PENDING" && r.maker !== user && (
                <form
                  className="row"
                  onKeyDown={requireExplicitAction}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
                    if (decision !== "yes" && decision !== "no") return;
                    const reason = new FormData(e.currentTarget).get("reason"),
                      approve = decision === "yes";
                    update("reviewCollectionReversal", r, () => ({
                      reason,
                      approve,
                    }));
                  }}
                >
                  <label>
                    Review reversal {r.reference}
                    <input name="reason" required minLength={3} />
                  </label>
                  <button value="yes">Approve {r.reference}</button>
                  <button value="no" className="soft">
                    Decline {r.reference}
                  </button>
                </form>
              )}
            </article>
          ))}
        {items.map((x: any) => (
          <article key={x.id} className="box">
            <strong>
              {x.reference} · {x.state} · {x.kind} · {money(x.amount)}
            </strong>
            <p>
              {x.debtor} · Invoice {x.invoice} · Proof {x.proof} · {x.maker}{" "}
              {x.reviewer && " · " + x.reviewer} {x.reason} · Authority{" "}
              {x.authority} ·{" "}
              {new Date(x.recorded).toLocaleString("en-IN", {
                timeZone: "Asia/Kolkata",
              })}{" "}
              IST {x.terms ?? x.agreement} {x.representative}{" "}
              {x.allocations
                .map((p: any) => p.publisher + " " + money(p.amountPaise))
                .join(", ")}
            </p>
            {x.state === "PENDING" && x.maker !== user && (
              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault();
                  const reason = new FormData(e.currentTarget).get("reason");
                  update("declineCollection", x, () => ({ reason }));
                }}
              >
                <label>
                  Reason for declining {x.reference}
                  <input name="reason" required minLength={3} />
                </label>
                <button>Decline instrument {x.reference}</button>
              </form>
            )}
            {["POSTED", "PARTIAL", "REVERSED"].includes(x.state) && (
              <p>
                Net verified {money(x.remaining)} · Available for reversal{" "}
                {money(x.available)}
                {x.kind === "COLLECT" && x.available < x.remaining && (
                  <small>
                    {" "}
                    · Check the remaining custody and pending reversals on this
                    invoice.
                  </small>
                )}
              </p>
            )}
            {x.available > 0 && (
              <details>
                <summary>Reverse {x.reference}</summary>
                <form
                  className="row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget),
                      el = e.currentTarget;
                    update(
                      "reverseCollection",
                      x,
                      () => ({
                        ...(x.allocations.length > 1
                          ? { allocations: publisherAmounts(f) }
                          : {}),
                        amountPaise: paise(String(f.get("amount"))),
                        reference: f.get("reference"),
                        reason: f.get("reason"),
                        proof: f.get("proof"),
                      }),
                      () => el.reset(),
                    );
                  }}
                >
                  <label>
                    Reversal amount INR
                    <input
                      type="number"
                      min="0.01"
                      max={x.available / 100}
                      step="0.01"
                      required
                      name="amount"
                    />
                  </label>
                  <label>
                    New reversal reference
                    <input name="reference" required />
                  </label>
                  <label>
                    Reversal proof
                    <input name="proof" required />
                  </label>
                  <label>
                    Reversal reason
                    <input name="reason" required minLength={3} />
                  </label>
                  {x.allocations.length > 1 && (
                    <PublisherAmounts reverse rows={x.allocations} />
                  )}
                  <button>Submit collection reversal</button>
                </form>
              </details>
            )}
          </article>
        ))}
      </fieldset>
    </details>
  );
}
