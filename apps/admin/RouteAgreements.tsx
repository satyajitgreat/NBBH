import { requireExplicitAction, resetVerification } from "./explicitAction";
import { useDeskPosting, type SubmitPosting } from "./useDeskPosting";
import { Evidence, ReviewEvidence, documentFingerprint } from "./RouteChecks";
import React, { useState } from "react";
import { call } from "../../packages/api-client/browser";
import { money, paise } from "../../packages/ui/shared";

export function publisherAmounts(f: FormData) {
  return Array.from(f.entries())
    .filter(([key, val]) => key.startsWith("offset.") && val && Number(val) > 0)
    .map(([k, v]) => ({
      publisher: k.slice(7),
      amountPaise: paise(String(v)),
    }));
}
export function PublisherAmounts({
  rows,
  reverse = false,
}: {
  rows: any[];
  reverse?: boolean;
}) {
  return (
    <fieldset>
      <legend>
        {reverse ? "Reversal by publisher" : "Publisher set-off only"}
      </legend>
      <p>
        Enter INR for each affected publisher. Leave unused rows blank. The sum
        must equal the amount above.
      </p>
      {rows?.map((p) => {
        const available = Number(reverse ? p.available : p.remaining);
        return (
          <label key={p.publisher}>
            {reverse ? "Restore" : "Allocate"} {p.publisher} ·{" "}
            {money(available)} available
            <input
              type="number"
              name={"offset." + p.publisher}
              disabled={!available || !p.publisher}
              min="0.01"
              max={available / 100}
              step="0.01"
            />
          </label>
        );
      })}
    </fieldset>
  );
}
export function SettlementForm({
  x,
  load,
  submit,
}: {
  x: any;
  load: () => Promise<void>;
  submit: SubmitPosting;
}) {
  const [kind, choose] = useState("");
  return (
    <form onKeyDown={requireExplicitAction}
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        submit(() => {
          const body: any = Object.fromEntries(new FormData(form));
          body.amountPaise = paise(body.amountPaise);
          for (const k of Object.keys(body))
            if (k.startsWith("offset.")) delete body[k];
          if (body.kind === "SETOFF") {
            body.agreement = x.terms.reference;
            body.allocations = publisherAmounts(new FormData(form));
          }
          return {
            op: "collection",
            id: x.id,
            version: x.version,
            body,
            saved() {
              form.reset();
              choose("");
            },
            read: load,
            async rejected(code) {
              if (code === "STALE_VERSION") await load();
            },
          };
        });
      }}
    >
      <label>
        Action
        <select
          required
          name="kind"
          value={kind}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="" disabled>
            Choose settlement method
          </option>
          {(!x.terms || x.terms.methods.includes("BANK")) && (
            <option value="BANK">Bank receipt</option>
          )}
          {x.channel === "ROUTED" &&
            x.terms?.methods.some(
              (m: string) => m === "REMIT" || (m === "SETOFF" && !x.stock_from),
            ) && (
              <>
                <option value="COLLECT">Agent collection</option>
                {x.terms.methods.includes("REMIT") && (
                  <option value="REMIT">Agent remittance</option>
                )}
                {!x.stock_from && x.terms.methods.includes("SETOFF") && (
                  <option value="SETOFF">Documented publisher set-off</option>
                )}
              </>
            )}
        </select>
      </label>
      <label>
        Amount (₹)
        <input required name="amountPaise" />
      </label>
      <label>
        Reference
        <input required name="reference" />
      </label>
      <label>
        Evidence ID
        <input required name="proof" />
      </label>
      {kind === "SETOFF" && (
        <PublisherAmounts
          rows={x.payables?.filter((p: any) =>
            x.terms.publishers.includes(p.publisher),
          )}
        />
      )}
      <button disabled={!kind}>Request verification</button>
    </form>
  );
}
export function RouteAgreements({
  user,
  refresh,
}: {
  user: string;
  refresh: () => Promise<void>;
}) {
  const [data, set] = useState<any>(),
    [filter, search] = useState("");
  const {
    submit,
    busy,
    pending,
    locked,
    feedback,
    refresh: reload,
  } = useDeskPosting("agreement");
  const load = async () => set(await call("routeAgreements"));
  async function sync() {
    await load();
    await refresh();
  }
  const match = (x: any) =>
    [
      x.authority,
      x.debtor,
      x.reference,
      x.representative,
      x.publisher,
      x.invoice,
      ...(x.publishers ?? []),
    ].some((v) => v?.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <details
      className="box"
      onToggle={(e) => {
        if (e.target === e.currentTarget && e.currentTarget.open && !locked)
          reload(load);
      }}
    >
      <summary data-guide="routeAgreements">
        Route agreements and direct payables
      </summary>
      {feedback}
      <button disabled={busy || pending} onClick={() => reload(sync)}>
        Refresh agreements
      </button>
      <fieldset disabled={busy || locked} className="stack">
        <details>
          <summary>Propose agreement or revision</summary>
          <form onKeyDown={requireExplicitAction}
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const el = e.currentTarget,
                f = new FormData(el);
              submit(async () => {
                const fingerprint = await documentFingerprint(f);
                f.delete("document");
                const body: any = { ...Object.fromEntries(f), fingerprint };
                body.methods = f.getAll("methods");
                body.publishers = String(body.publishers)
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean);
                body.revision = Number(body.revision);
                return {
                  op: "proposeRouteTerms",
                  body,
                  saved: () => el.reset(),
                  read: load,
                };
              });
            }}
          >
            <p>
              Use the invoice authority and school account. Enter the current
              approved revision or zero for a new authority. Approval replaces
              the previous terms immediately. Leave all methods unchecked to
              suspend settlements.
            </p>
            {Object.entries({
              debtor: "School account ID",
              authority: "Route authority",
              representative: "Representative ID",
              reference: "Route agreement reference",
              proof: "Agreement evidence",
              reason: "Agreement reason",
            }).map(([name, label]) => (
              <label key={name}>
                {label}
                <input name={name} required />
              </label>
            ))}
            <label>
              Current approved revision
              <input
                type="number"
                name="revision"
                min="0"
                defaultValue="0"
                required
              />
            </label>
            <label>
              Valid through IST
              <input type="date" name="expires" required />
            </label>
            <label>
              <input type="checkbox" name="methods" value="BANK" /> Instrument
              payable to NBBH
            </label>
            <label>
              <input type="checkbox" name="methods" value="REMIT" /> Agent
              remittance
            </label>
            <label>
              <input type="checkbox" name="methods" value="SETOFF" /> Documented
              publisher adjustment
            </label>
            <label>
              Publisher IDs for set-off, comma separated
              <input name="publishers" />
            </label>
            <Evidence label="Signed agreement" />
            <button>Submit route agreement</button>
          </form>
        </details>
        <label>
          Find agreement or payable
          <input
            type="search"
            value={filter}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        {data?.items.filter(match).map((x: any) => (
          <article key={x.id + ":" + x.version} className="box">
            <strong>
              {x.reference} · {x.state} · Revision {x.revision}
            </strong>
            <p>
              {x.debtor} · {x.authority} · {x.representative} · Through{" "}
              {x.expires} IST
            </p>
            <p>
              {x.methods.join(", ") || "Suspend all settlements"} ·{" "}
              {x.publishers.join(", ")} · Evidence {x.proof}
            </p>
            <p>
              {x.maker} · {x.reason}{" "}
              {x.reviewer && " · " + x.reviewer + " · " + x.decision}
            </p>
            <p>
              {x.identity_ref} · {x.display_name} · {x.issuer} · {x.issued}
            </p>
            <small style={{ overflowWrap: "anywhere" }}>
              {x.state === "PENDING" && x.fingerprint
                ? "Fingerprint withheld during review."
                : x.fingerprint ? "SHA-256 prefix " + x.fingerprint
                : "Legacy terms require new evidence."}
            </small>
            {x.state === "PENDING" && x.maker !== user && (
              <ReviewEvidence
                label={"agreement " + x.reference}
                op="reviewRouteTerms"
                row={x}
                submit={submit}
                read={sync}
              />
            )}
          </article>
        ))}
        <h3>Routed exposure</h3>
        <p>
          Custody age counts calendar days in India from the oldest unsettled
          collection, assuming the oldest funds settle first.
        </p>
        {data?.exposure.filter(match).map((x: any) => (
          <article key={x.invoice}>
            <strong>
              {x.invoice} · {x.debtor} · {x.authority} ·{" "}
              {x.representative ?? "Unassigned"}
            </strong>
            <p>
              Due {x.due} · Debt {money(x.debt)} · Custody {money(x.custody)}{" "}
              {x.days != null && " · " + x.days + " days"} · Remitted{" "}
              {money(x.remitted)} · Set-off {money(x.applied)}
            </p>
          </article>
        ))}
        <h3>Direct publisher balances</h3>
        {data?.balances.filter(match).map((x: any) => (
          <article key={x.invoice + "/" + x.publisher}>
            <strong>
              {x.invoice} · {x.publisher ?? "Unknown publisher"}
            </strong>
            <p>
              {x.debtor} · {x.authority} · Due {x.due} · Cost {money(x.cost)} ·
              Applied {money(x.applied)} · Remaining {money(x.remaining)}
            </p>
          </article>
        ))}
      </fieldset>
    </details>
  );
}
