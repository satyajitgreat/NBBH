import React, { useState } from "react";
import { call } from "../../packages/api-client";
import { stamp, useTask } from "../../packages/ui/shared";
export function IncidentGate() {
  const [status, set] = useState<any>(),
    [reason, why] = useState(""),
    [evidence, ref] = useState(""),
    [verified, verify] = useState(false),
    [checked, check] = useState(false);
  const { run, busy, alert } = useTask();
  async function refresh() {
    const current = await call("gateStatus");
    set(current);
    why("");
    ref("");
    verify(false);
    check(false);
  }
  function submit(action: string) {
    run(async () => {
      const accepting = action === "ACCEPT";
      if (
        !window.confirm(
          action === "STOP"
            ? "Stop new server transactions now? Contact disconnected counters immediately."
            : accepting
              ? "Allow " + status.proposed + " operations?"
              : "Record this incident decision?",
        )
      )
        return;
      await call("changeGate", {
        id: status.id,
        version: status.version,
        body: {
          action,
          reason: reason.trim(),
          evidence: evidence.trim(),
          ...(accepting && verified ? { reconciled: true } : {}),
          ...(accepting && checked ? { devicesChecked: true } : {}),
        },
      });
      window.dispatchEvent(new Event("service-change"));
      set(undefined);
      await refresh();
    });
  }
  const disabled = busy || !reason.trim() || !evidence.trim();
  return (
    <details className="box">
      <summary data-guide="gateStatus">Incident pause and restart</summary>
      <p>
        Contact disconnected tills separately. Keep all receipts and unsent
        sales. A pause stops new server transactions and sync. Pickup only
        allows preparation and collection of paid orders.
      </p>
      <button type="button" disabled={busy} onClick={() => run(refresh)}>
        Check incident status
      </button>
      {alert}
      {status && (
        <>
          <h3>Service mode · {status.mode}</h3>
          <p>Outstanding allocations · {status.devices.length}</p>
          {status.devices.map((d: any) => (
            <p key={d.id}>
              {d.loc} · {d.uid} · {d.device} · {d.state} · Next sequence{" "}
              {d.nextSequence} · Expires {stamp(d.expires)}
            </p>
          ))}
          <label>
            Incident evidence reference
            <input value={evidence} onChange={(e) => ref(e.target.value)} />
          </label>
          <label>
            Incident reason
            <input value={reason} onChange={(e) => why(e.target.value)} />
          </label>
          {(status.mode !== "HOLD" || status.proposed) && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => submit("STOP")}
            >
              Pause transactions
            </button>
          )}
          {status.proposed ? (
            <>
              <p>
                Requested by {status.proposer} · {status.proposed}. Another
                administrator must decide.
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={verified}
                  onChange={(e) => verify(e.target.checked)}
                />
                I verified reconciliation and integrity checks
              </label>
              {!!status.devices.length && (
                <label>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => check(e.target.checked)}
                  />
                  I checked all outstanding allocations with staff
                </label>
              )}
              <button
                type="button"
                disabled={
                  disabled || !verified || (!checked && !!status.devices.length)
                }
                onClick={() => submit("ACCEPT")}
              >
                Approve restart
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => submit("DECLINE")}
              >
                Decline restart
              </button>
            </>
          ) : (
            status.mode !== "OPEN" && (
              <>
                {status.mode === "HOLD" && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => submit("REQUEST_PICKUP")}
                  >
                    Request pickup only
                  </button>
                )}
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => submit("REQUEST_OPEN")}
                >
                  Request full restart
                </button>
              </>
            )
          )}
          {status.history.map((h: any) => (
            <p key={h.revision}>
              {stamp(h.recorded)} · {h.actor} · {h.action} · {h.priorMode} →{" "}
              {h.mode} · {h.evidence} · {h.reason} · Allocations {h.deviceCount}
              {h.reconciled ? " · Reconciled" : ""}
              {h.devicesChecked ? " · Devices checked" : ""}
            </p>
          ))}
        </>
      )}
    </details>
  );
}
