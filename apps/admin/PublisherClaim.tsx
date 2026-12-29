import { requireExplicitAction, resetVerification } from "./explicitAction";
import React, { useState } from "react";
import type { PublisherClaim as Claim } from "../../packages/contracts/returns";
import { money, stamp } from "../../packages/ui/shared";
import { Scanner } from "./Scanner";

export type PublisherAction =
  | "dispatchReturn"
  | "verifyCredit"
  | "receivePublisherReplacement"
  | "reviewPublisherReplacement"
  | "resendPublisherReplacement";
type Case = {
  id: string;
  version: number;
  state: string;
  quantity: number;
  reviewer: string | null;
  claim: Claim;
};
type Props = {
  user: { role: string; userId: string };
  row: Case;
  save: (op: PublisherAction, row: Case, body: Record<string, unknown>) => void;
  stockDesk?: boolean;
};

export function claimOpen(i: Case) {
  const c = i.claim;
  return c ? i.quantity - c.credited - c.replaced - c.returned - c.disposed : 0;
}

export function PublisherClaim({ user, row, save, stockDesk = false }: Props) {
  const [code, scan] = useState("");
  const c = row.claim;
  if (!c) return null;
  const admin = user.role === "ADMIN",
    wh = user.role === "WAREHOUSE",
    a = c.accounts;
  const current = c.replacements.find((p) => !p.redispatch && !p.approved);
  const form = (
    op: PublisherAction,
    fields: React.ReactNode,
    attestation: string,
    title: string,
    extra: Record<string, unknown> = {},
  ) => (
    <form key={op + row.id + ":" + row.version}
      onChange={resetVerification}
      onKeyDown={requireExplicitAction}
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const body: Record<string, unknown> = {
          ...Object.fromEntries(new FormData(e.currentTarget)),
          ...extra,
        };
        if (body.quantity !== undefined) body.quantity = Number(body.quantity);
        if (body.creditPaise !== undefined)
          body.creditPaise = Number(body.creditPaise);
        if (op === "reviewPublisherReplacement") {
          body.approved = body.approval === "yes";
          delete body.approval;
        }
        save(op, row, body);
      }}
    >
      {fields}
      <label className="row">
        <input key={code} type="checkbox" required />
        {attestation}
      </label>
      <button>{title}</button>
    </form>
  );
  const doc = (title: string) => (
    <label>
      {title}
      <input
        name="reference"
        required
        maxLength={100}
        pattern="[A-Za-z0-9_.\-]+"
      />
    </label>
  );
  const reason = (title: string) => (
    <label>
      {title}
      <input name="reason" minLength={3} maxLength={300} required />
    </label>
  );
  const quantity = (
    <label>
      Copies on this document
      <input
        type="number"
        required
        min={1}
        max={c.transit}
        defaultValue={1}
        name="quantity"
      />
    </label>
  );
  const ready = row.state === "DISPATCHED";
  return (
    <div className="stack">
      {!stockDesk && (
        <b>
          {c.publisher} · {c.order} {c.dispatch && " · Dispatch " + c.dispatch}
        </b>
      )}
      <p>
        {claimOpen(row)} unresolved · {c.transit} in publisher transit ·{" "}
        {c.checking} held for checks · {c.replaced} replaced · {c.credited}{" "}
        credited
      </p>
      {a && (
        <div className="sf-highlight">
          <b>Order balance · {a.invoice || c.order}</b>
          <p>
            Invoiced {money(a.billedPaise)} · Credits {money(a.creditedPaise)} ·
            Applied {money(a.paidPaise)}
          </p>
          <b>
            {a.balancePaise < 0 ? "Credit due" : "Outstanding"}{" "}
            {money(Math.abs(a.balancePaise))}
          </b>
          {claimOpen(row) > 0 && (
            <p>Payment on hold until the claim is resolved.</p>
          )}
          {!stockDesk &&
            a.notes.map((n) => (
              <p key={n.reference}>
                {n.reference} · {n.units} credited · {money(n.amountPaise)} ·{" "}
                {n.verifiedBy} · {n.reason}
              </p>
            ))}
        </div>
      )}
      {c.replacements.map((p) => (
        <div className="line" key={p.id}>
          <b>
            {p.reference} · {p.quantity} replacement{" "}
            {p.quantity === 1 ? "copy" : "copies"} ·{" "}
            {p.redispatch
              ? "Sent back"
              : p.approved === null
                ? "Awaiting review"
                : p.approved
                  ? "Released"
                  : "Rejected"}
          </b>
          <p>
            {p.receiver} · {stamp(p.received)} · {p.barcode} · {p.reason}
          </p>
          {p.reviewed && (
            <p>
              {p.reviewer} · {stamp(p.reviewed)} · {p.decision}
            </p>
          )}
          {p.redispatch && (
            <p>
              Sent under {p.redispatch} · {p.sender} · {stamp(p.sent!)}
            </p>
          )}
        </div>
      ))}
      {!stockDesk &&
        wh &&
        row.state === "RETURN_APPROVED" &&
        form(
          "dispatchReturn",
          doc("Return consignment reference"),
          "I handed these copies to the carrier.",
          "Confirm publisher dispatch",
        )}
      {ready && wh && (
        <details>
          <summary>Receive publisher replacement</summary>
          <p>
            Only accept the same title and edition. Keep this parcel separate
            until reviewed. Enter one condition per receipt.
          </p>
          {form(
            "receivePublisherReplacement",
            <>
              {doc("Replacement receipt reference")}
              {quantity}
              <Scanner
                product
                label="Scan replacement barcode"
                onCode={scan}
                onStart={() => scan("")}
              />
              <label>
                Replacement barcode or unbarcoded SKU
                <input
                  name="barcode"
                  required
                  value={code}
                  onChange={(e) => scan(e.target.value)}
                  maxLength={150}
                />
              </label>
              {reason("Edition, condition and publisher slip")}
            </>,
            "I counted the parcel and matched its title and edition.",
            "Hold replacement for review",
            { checked: true },
          )}
        </details>
      )}
      {admin &&
        current &&
        row.state === "REPLACEMENT_REVIEW" &&
        (row.reviewer === user.userId || current.receiver === user.userId ? (
          <p>A different administrator must review this parcel.</p>
        ) : (
          <>
            <p>
              Acceptance restores stock at the original cost. It leaves the
              invoice amount unchanged.
            </p>
            {form(
              "reviewPublisherReplacement",
              <>
                <label>
                  Replacement decision
                  <select required name="approval" defaultValue="">
                    <option value="" disabled>
                      Choose after inspection
                    </option>
                    <option value="yes">Release to saleable stock</option>
                    <option value="no">Reject and hold for return</option>
                  </select>
                </label>
                {reason("Independent replacement checks")}
              </>,
              "I checked the receipt, edition, pages and binding.",
              "Record replacement decision",
              { receipt: current.id, checked: true },
            )}
          </>
        ))}
      {wh &&
        current &&
        row.state === "REPLACEMENT_REJECTED" &&
        form(
          "resendPublisherReplacement",
          doc("New return consignment reference"),
          "I handed the rejected parcel back to the carrier.",
          "Record replacement redispatch",
          { receipt: current.id, checked: true },
        )}
      {!stockDesk &&
        ready &&
        admin &&
        (row.reviewer === user.userId ? (
          <p>Another administrator must verify the publisher credit.</p>
        ) : (
          <details>
            <summary>Verify publisher credit note</summary>
            <p>
              Apply the exact recorded cost. For negotiated credits or refusals
              use Stock control → Damage and publisher returns.
            </p>
            {form(
              "verifyCredit",
              <>
                {doc("Credit note reference")}
                {quantity}
                <label>
                  Verified credit in paise
                  <input
                    type="number"
                    name="creditPaise"
                    required
                    min={1}
                    max={1000000000000}
                  />
                </label>
                {reason("Invoice and credit evidence")}
              </>,
              "I verified this note against the invoice and dispatch.",
              "Apply publisher credit",
            )}
          </details>
        ))}
      {!stockDesk && row.state === "RETURN_DUE" && (
        <p>
          Use Stock control → Damage and publisher returns to handle the refused
          copies.
        </p>
      )}
    </div>
  );
}
