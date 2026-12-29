import { requireExplicitAction } from "./explicitAction";
import React, { useState } from "react";
import { call } from "../../packages/api-client/browser";
import { money } from "../../packages/ui/shared";
import { useDeskPosting, type SubmitPosting } from "./useDeskPosting";

export async function documentFingerprint(f: FormData) {
  const file = f.get("document");
  if (!(file instanceof File) || !file.size)
    throw Error("Select a nonempty evidence file");
  const digest = await crypto.subtle.digest(
    "SHA-256",
    await file.arrayBuffer(),
  );
  return Array.from(new Uint8Array(digest), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
}
export function Evidence({ label }: { label: string }) {
  return (
    <fieldset>
      <legend>{label}</legend>
      <label>
        Issuing organisation
        <input required name="issuer" minLength={3} />
      </label>
      <label>
        Date issued
        <input type="date" name="issued" required />
      </label>
      <label>
        Evidence file
        <input type="file" required name="document" />
      </label>
      <small>
        The browser records a SHA-256 fingerprint only. Keep the signed original
        in the authorised records store. Never enter government ID numbers.
      </small>
    </fieldset>
  );
}
export function ReviewEvidence({
  label,
  op,
  row,
  submit,
  read,
}: {
  label: string;
  op: "reviewRouteCheck" | "reviewRouteTerms";
  row: { id: string; version: number };
  submit: SubmitPosting;
  read: () => Promise<void>;
}) {
  return (
    <form onKeyDown={requireExplicitAction}
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const f = new FormData(form);
        const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute(
          "value",
        );
        if (decision !== "yes" && decision !== "no") return;
        const approve = decision === "yes";
        submit(async () => ({
          op,
          id: row.id,
          version: row.version,
          read,
          saved: () => form.reset(),
          body: {
            approve,
            reason: f.get("reason"),
            ...(approve ? { fingerprint: await documentFingerprint(f) } : {}),
          },
        }));
      }}
    >
      <fieldset>
        <label>
          Review {label}
          <input required name="reason" minLength={3} />
        </label>
        <label>
          Independent copy for {label}
          <input type="file" name="document" />
        </label>
        <p>
          Check the issuer, signature, dates and scope. Approval requires a
          matching copy. Decline with findings if you cannot verify it.
        </p>
        <button value="yes">
          Approve {label.replace(/^agreement /, "terms ")}
        </button>
        <button value="no" className="soft">
          Decline {label.replace(/^agreement /, "terms ")}
        </button>
      </fieldset>
    </form>
  );
}
export function RouteChecks({
  user,
  refresh,
}: {
  user: string;
  refresh: () => Promise<void>;
}) {
  const {
    submit: post,
    busy,
    pending,
    locked,
    feedback,
    refresh: reload,
  } = useDeskPosting("representative");
  const [data, set] = useState<any>(),
    [query, search] = useState("");
  const load = async () => set(await call("routeChecks"));
  async function sync() {
    await load();
    await refresh();
  }
  const match = (x: any) =>
    [
      x.reference,
      x.invoice_ref,
      x.sku,
      x.debtor,
      x.authority,
      x.representative,
      x.display_name,
      x.publisher,
      x.original,
    ].some((v) => v?.toLowerCase().includes(query.trim().toLowerCase()));
  function submit(e: React.FormEvent<HTMLFormElement>, line?: any) {
    e.preventDefault();
    const el = e.currentTarget,
      f = new FormData(el);
    post(async () => {
      const fingerprint = await documentFingerprint(f);
      f.delete("document");
      const body: any = {
        ...Object.fromEntries(f),
        fingerprint,
        revision: line?.revision ?? Number(f.get("revision")),
      };
      if (line) {
        body.invoice = line.invoice;
        body.sku = line.sku;
      } else body.disabled = f.has("disabled");
      return {
        op: line ? "mapRoutePublisher" : "checkRepresentative",
        body,
        saved: () => el.reset(),
        read: load,
      };
    });
  }
  const fields = (
    <>
      <label>
        Review reference
        <input name="reference" required />
      </label>
      <label>
        Document reference
        <input name="proof" required />
      </label>
      <label>
        Reason
        <input name="reason" required minLength={3} />
      </label>
    </>
  );
  return (
    <details
      className="box"
      onToggle={(e) => {
        if (e.target === e.currentTarget && e.currentTarget.open && !locked)
          reload(load);
      }}
    >
      <summary>Representative checks and historical publishers</summary>
      {feedback}
      <button disabled={busy || pending} onClick={() => reload(load)}>
        Refresh checks
      </button>
      <fieldset disabled={busy || locked} className="stack">
        <details>
          <summary>Verify, renew or disable a representative</summary>
          <form onKeyDown={requireExplicitAction} className="stack" onSubmit={(e) => submit(e)}>
            <p>
              Use a school-issued appointment or withdrawal letter. Renewing or
              disabling an identity invalidates its earlier agreements. Propose
              a fresh agreement after renewal.
            </p>
            {Object.entries({
              debtor: "School account",
              authority: "Authority ID",
              representative: "Representative code",
              displayName: "Representative name",
            }).map(([k, v]) => (
              <label key={k}>
                {v}
                <input required name={k} />
              </label>
            ))}
            <label>
              Identity valid through IST
              <input type="date" required name="expires" />
            </label>
            <label>
              Current identity revision
              <input
                required
                type="number"
                min="0"
                defaultValue="0"
                name="revision"
              />
            </label>
            <label>
              <input type="checkbox" name="disabled" /> Disable this authority
            </label>
            {fields}
            <Evidence label="Identity evidence" />
            <button>Submit identity check</button>
          </form>
        </details>
        <label>
          Search checks and invoice lines
          <input
            type="search"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        {data?.items.filter(match).map((x: any) => (
          <article className="box" key={x.id + ":" + x.version}>
            <strong>
              {x.reference} · {x.state} · Revision {x.revision}
            </strong>
            <p>
              {x.debtor} ·{" "}
              {x.kind === "IDENTITY"
                ? [
                    x.authority,
                    x.representative,
                    x.display_name,
                    x.disabled ? "Disable" : "Valid through " + x.expires,
                  ].join(" · ")
                : x.invoice_ref +
                  " · " +
                  x.sku +
                  " · " +
                  (x.prior ?? "Unknown") +
                  " → " +
                  x.publisher}
            </p>
            <p>
              {x.issuer} · {x.issued} · {x.proof} · {x.maker} · {x.reason}
            </p>
            <small style={{ overflowWrap: "anywhere" }}>
              {x.state === "PENDING" ? "Fingerprint withheld during review." : "SHA-256 prefix " + x.fingerprint}
            </small>
            {x.reviewer && (
              <p>
                {x.reviewer} · {x.decision}
              </p>
            )}
            {x.state === "PENDING" && x.maker !== user && (
              <ReviewEvidence
                label={"check " + x.reference}
                op="reviewRouteCheck"
                row={x}
                submit={post}
                read={sync}
              />
            )}
          </article>
        ))}
        <h3>Direct invoice lines</h3>
        {data?.lines.filter(match).map((x: any) => (
          <details key={JSON.stringify([x.invoice, x.sku, x.revision, x.publisher])} className="box">
            <summary>
              {x.reference} · {x.sku} · {x.publisher ?? "Unknown"} ·{" "}
              {money(x.cost)} {x.needs_review ? "· Review required" : ""}
            </summary>
            <p>
              {x.debtor} · Original {x.original ?? "Unknown"} · Revision{" "}
              {x.revision}. Clear active set-offs before changing a publisher.
            </p>
            <form onKeyDown={requireExplicitAction} className="stack" onSubmit={(e) => submit(e, x)}>
              <label>
                Confirmed publisher ID
                <input
                  name="publisher"
                  required
                  defaultValue={x.publisher ?? ""}
                />
              </label>
              {fields}
              <Evidence label="Supplier invoice" />
              <button>Submit publisher check</button>
            </form>
          </details>
        ))}
      </fieldset>
    </details>
  );
}
