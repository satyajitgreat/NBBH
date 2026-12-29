import { requireExplicitAction } from "./explicitAction";
import { useFinanceCommand } from "./useFinanceCommand";
import React from "react";
import { money, useTask } from "../../packages/ui/shared";

type Reload = () => Promise<void>;
export function BankRequest({
  item,
  route = false,
  reload,
}: {
  item: any;
  route?: boolean;
  reload: Reload;
}) {
  const { run, alert, busy } = useTask();
  const send = useFinanceCommand();
  return (
    <details>
      <summary>
        {route ? "Correct journal mapping" : "Undo statement match"}
      </summary>
      <form
        onKeyDown={requireExplicitAction}
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget,
            fields = new FormData(form);
          run(async () => {
            await send(route ? "correctBankMap" : "undoBankMatch", {
              id: route ? item.journalId : item.id,
              version: route ? item.revision : item.version,
              body: {
                reference: fields.get("reference"),
                reason: fields.get("reason"),
                ...(route
                  ? { account: fields.get("account"), rail: fields.get("rail") }
                  : {}),
              },
            });
            form.reset();
            await reload();
          });
        }}
      >
        {alert}
        {route ? (
          <>
            <small>
              Original mapping {item.account} · {item.rail} · revision{" "}
              {item.revision}
            </small>
            <label>
              Correct account alias
              <input name="account" required minLength={2} />
            </label>
            <label>
              Correct rail
              <select
                aria-label="Correct rail"
                name="rail"
                defaultValue={item.rail}
              >
                <option>BANK</option>
                <option>UPI</option>
              </select>
            </label>
          </>
        ) : (
          <small>
            Use for a matching mistake only. Approval releases this row’s
            allocations and offsets its fee or fee refund in the current period.
            The original payment stays posted. For a bank reversal, import the
            outgoing row instead.
          </small>
        )}
        <label>
          Correction reference
          <input required name="reference" />
        </label>
        <label>
          Correction reason
          <input name="reason" minLength={3} required />
        </label>
        <button disabled={busy}>
          {route ? "Request mapping correction" : "Request match reversal"}
        </button>
      </form>
    </details>
  );
}
export function BankChanges({
  desk,
  user,
  reload,
}: {
  desk: any;
  user: string;
  reload: Reload;
}) {
  const { run, busy, alert } = useTask();
  const send = useFinanceCommand();
  return (
    <details>
      <summary>
        Bank corrections ·{" "}
        {desk.changes.filter((x: any) => x.version === 1).length} pending
      </summary>
      {alert}
      {desk.changes.map((x: any) => {
        const row = desk.items.find((r: any) => r.id === x.rowId);
        const j = desk.unmatched.find((r: any) => r.journalId === x.journalId);
        return (
          <article className="box stack" key={x.id}>
            <strong>
              {x.reference} · {x.state}
            </strong>
            <span>
              {x.oldAccount} · {x.oldRail}
            </span>
            {row ? (
              <>
                <span>
                  Undo {row.reference} · {row.batch} · {row.direction}{" "}
                  {money(row.amountPaise)}
                </span>
                <small>
                  Fee {money(row.feePaise)} · Refunded fee{" "}
                  {money(row.feeRefundPaise)}
                </small>
                {row.allocations.map((p: any) => (
                  <small key={p.journalId}>
                    Journal {p.journalId} · {money(p.amountPaise)}
                  </small>
                ))}
              </>
            ) : (
              <span>
                Journal {x.journalId}{" "}
                {j && " · " + j.reference + " · " + money(j.amountPaise)} →{" "}
                {x.account} · {x.rail}
              </span>
            )}
            <small>
              {x.maker} · {x.reason}
            </small>
            {x.reviewer && (
              <small>
                {x.reviewer} · {x.decision}{" "}
                {x.adjustment && " · Adjustment journal " + x.adjustment}
              </small>
            )}
            {x.version === 1 && x.maker !== user && (
              <form
                onKeyDown={requireExplicitAction}
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
                  if (decision !== "yes" && decision !== "no") return;
                  const reason = new FormData(e.currentTarget).get("reason");
                  const approve = decision === "yes";
                  run(async () => {
                    await send("reviewBankChange", {
                      id: x.id,
                      version: x.version,
                      body: { approve, reason },
                    });
                    await reload();
                  });
                }}
              >
                <label>
                  Bank correction review
                  <input name="reason" required minLength={3} />
                </label>
                <button disabled={busy} value="yes">
                  {row
                    ? "Approve match reversal"
                    : "Approve mapping correction"}
                </button>
                <button className="light" disabled={busy} value="no">
                  Decline bank correction
                </button>
              </form>
            )}
          </article>
        );
      })}
    </details>
  );
}
