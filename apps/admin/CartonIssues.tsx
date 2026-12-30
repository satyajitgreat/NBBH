import { requireExplicitAction } from "./explicitAction";
import React, { useState } from "react";
import { stamp } from "../../packages/ui/shared";
import type { Submit } from "./dockSubmission";
const labels = {
  CARRIER_RETURN: "Returned to the carrier",
  PUBLISHER_RETURN: "Returned to the publisher",
  RECOUNT: "Usable after recount",
};
type Decision = {
  id: string;
  action: keyof typeof labels;
  quantity: number;
  skuId: string | null;
  reference: string;
  reason: string;
  actor: string;
  created: string;
  reviewer: string | null;
  approved: boolean | null;
  decision: string | null;
  decided: string | null;
  receipt: string | null;
};
export type CartonIssue = {
  carton: string;
  lineNo: number;
  ordinal: number;
  carrier: string;
  lr: string;
  publisher: string;
  purchaseReference: string;
  description: string;
  quantity: number;
  remaining: number;
  version: number;
  reportedBy: string;
  checkedAt: string;
  history: Decision[];
  outstanding: { skuId: string; title: string; remaining: number }[];
};
type Context = { user: { role: string; userId: string }; submit: Submit };
function resetVerification(e: React.FormEvent<HTMLFormElement>) {
  const checked = e.currentTarget.elements.namedItem("checked");
  if (checked instanceof HTMLInputElement && e.target !== checked) checked.checked = false;
}
function Proposal({ item, submit }: { item: CartonIssue; submit: Submit }) {
  const [action, setAction] = useState("");
  const [sku, select] = useState("");
  const recount = action === "RECOUNT";
  const limit = Math.min(
    item.remaining,
    recount
      ? (item.outstanding.find((x) => x.skuId === sku)?.remaining ?? 0)
      : item.remaining,
  );
  return (
    <details>
      <summary>Record a physical check</summary>
      <form onKeyDown={requireExplicitAction}
        onChange={resetVerification}
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          submit("proposeDockIssue", item.carton, item.version, {
            lineNo: item.lineNo,
            action,
            quantity: Number(f.get("quantity")),
            reference: f.get("reference"),
            reason: f.get("reason"),
            checked: f.has("checked"),
            ...(recount ? { skuId: sku } : {}),
          });
        }}
      >
        <label>
          Outcome
          <select
            required
            value={action}
            onChange={(e) => {
              setAction(e.target.value);
              select("");
            }}
          >
            <option value="">Choose a verified outcome</option>
            {Object.entries(labels).map(([code, name]) => (
              <option
                key={code}
                disabled={code === "RECOUNT" && !item.outstanding.length}
                value={code}
              >
                {name}
              </option>
            ))}
          </select>
        </label>
        {!item.outstanding.length && (
          <p className="note">
            All ordered quantities have arrived. Additional pieces cannot be
            received against this PO.
          </p>
        )}
        {recount && (
          <>
            <label>
              Outstanding title
              <select
                required
                value={sku}
                onChange={(e) => select(e.target.value)}
              >
                <option value="">Choose the checked edition</option>
                {item.outstanding.map((s) => (
                  <option key={s.skuId} value={s.skuId}>
                    {s.skuId} · {s.title} · {s.remaining} outstanding
                  </option>
                ))}
              </select>
            </label>
            <p>
              Use this only for pieces still at the warehouse that have never
              been received. Approval will post a goods receipt at this site.
            </p>
          </>
        )}
        {action && limit > 0 && (
          <React.Fragment key={JSON.stringify([action, sku, limit])}>
            <label>
              Copies checked
              <input
                name="quantity"
                key={action + sku}
                type="number"
                required
                min={1}
                max={limit}
                defaultValue={limit}
              />
            </label>
            <label>
              {recount
                ? "Recount sheet reference"
                : "Signed handback reference"}
              <input
                name="reference"
                required
                maxLength={100}
                pattern="[a-zA-Z0-9._\-]+"
              />
            </label>
            <label>
              Inspection notes
              <textarea name="reason" required minLength={3} maxLength={300} />
            </label>
            <label className="actions">
              <input name="checked" type="checkbox" required />I verified the
              edition, physical count and evidence.
            </label>
            <button>Send for independent review</button>
          </React.Fragment>
        )}
      </form>
    </details>
  );
}
function Review({
  item,
  proposal,
  submit,
}: {
  item: CartonIssue;
  proposal: Decision;
  submit: Submit;
}) {
  const action = proposal.action === "RECOUNT";
  return (
    <form onKeyDown={requireExplicitAction}
      onChange={resetVerification}
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        submit("reviewDockIssue", item.carton, item.version, {
          lineNo: item.lineNo,
          proposalId: proposal.id,
          approve: f.get("approve") === "yes",
          reason: f.get("reason"),
          checked: f.has("checked"),
        });
      }}
    >
      <p className="note">
        {action
          ? "Approval receives " +
            proposal.quantity +
            " × " +
            proposal.skuId +
            " against " +
            item.purchaseReference +
            " and posts the inventory entry."
          : "Approval records the handback only. Stock, invoice and payable amounts stay unchanged."}
      </p>
      <label>
        Decision
        <select name="approve" required defaultValue="">
          <option value="">Check the evidence first</option>
          <option value="yes">
            {action ? "Approve and receive copies" : "Confirm handback"}
          </option>
          <option value="no">Decline and request another check</option>
        </select>
      </label>
      <label>
        Review notes
        <textarea name="reason" required minLength={3} maxLength={300} />
      </label>
      <label className="actions">
        <input type="checkbox" name="checked" required />I checked the evidence
        and quantity independently.
      </label>
      <button>Record decision</button>
    </form>
  );
}
function Evidence({ entry: x }: { entry: Decision }) {
  return (
    <div className="line stack">
      <b>
        {labels[x.action]} · {x.quantity}
        {x.skuId ? " × " + x.skuId : ""}
      </b>
      <small>
        {stamp(x.created)} · {x.actor} · {x.reference}
      </small>
      <p>{x.reason}</p>
      {x.approved !== null && (
        <p>
          {x.approved ? "Approved" : "Declined"} by {x.reviewer} ·{" "}
          {stamp(x.decided!)} · {x.decision}
        </p>
      )}
      {x.receipt && <small>Goods receipt · {x.receipt}</small>}
    </div>
  );
}
export function CartonIssues({
  items,
  user,
  submit,
}: Context & { items: CartonIssue[] }) {
  const [all, include] = useState(false);
  const open = items.filter((x) => x.remaining > 0);
  return (
    <section className="stack">
      <div className="row">
        <h2>Carton exceptions</h2>
        <b className={open.length ? "note" : "status"}>
          {open.reduce((n, x) => n + x.remaining, 0)} pieces awaiting resolution
        </b>
      </div>
      <p>
        Keep these items separate from sellable stock. A warehouse worker
        records the evidence and a different reviewer confirms it. Replacements
        in another carton must follow normal receiving.
      </p>
      <label className="actions">
        <input
          type="checkbox"
          checked={all}
          onChange={(e) => include(e.target.checked)}
        />
        Include resolved reports
      </label>
      {!(all ? items : open).length && (
        <p>No {all ? "" : "open "}carton exceptions.</p>
      )}
      {(all ? items : open).map((item) => {
        const pending = item.history.find((e) => e.approved === null);
        const past = item.history.filter((e) => e.approved !== null);
        const reviewer =
          ["ADMIN", "MANAGER"].includes(user.role) &&
          user.userId !== pending?.actor &&
          user.userId !== item.reportedBy;
        return (
          <article
            className="box stack"
            key={[item.carton, item.lineNo, item.version].join("/")}
          >
            <div className="row">
              <h3>
                {item.carrier} · LR {item.lr} · Carton {item.ordinal}
              </h3>
              <b className={item.remaining ? "note" : "status"}>
                {pending
                  ? "Awaiting review"
                  : item.remaining
                    ? "Needs a check"
                    : "Resolved"}
              </b>
            </div>
            <small>
              {item.publisher} · {item.purchaseReference} · Report {item.lineNo}{" "}
              · {stamp(item.checkedAt)} · {item.reportedBy}
            </small>
            <b>{item.description}</b>
            <p>
              {item.quantity} set aside · {item.quantity - item.remaining}{" "}
              resolved · {item.remaining} open
            </p>
            {pending ? (
              <>
                <Evidence entry={pending} />
                {reviewer ? (
                  <Review item={item} proposal={pending} submit={submit} />
                ) : (
                  <p>Waiting for an independent manager or administrator.</p>
                )}
              </>
            ) : (
              item.remaining > 0 &&
              (user.role === "WAREHOUSE" ? (
                <Proposal item={item} submit={submit} />
              ) : (
                <p>Waiting for the receiving team to record the outcome.</p>
              ))
            )}
            {past.length > 0 && (
              <details>
                <summary>Decision history ({past.length})</summary>
                {past.map((entry) => (
                  <Evidence entry={entry} key={entry.id} />
                ))}
              </details>
            )}
          </article>
        );
      })}
    </section>
  );
}
