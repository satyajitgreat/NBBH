import React, { useEffect, useRef, useState } from "react";
import type { Operation } from "../../packages/api-client";
import { call } from "../../packages/api-client/browser";
import { useTask } from "../../packages/ui/shared";

// Only active staff screens may retain uncertain write instructions.
type Read = () => Promise<void>;
type Instruction = {
  op: Operation;
  id?: string;
  version?: number;
  body: unknown;
  saved: (result: any) => void;
  read: Read;
  checkExchange?: () => Promise<boolean>;
  rejected?: (code: string) => Promise<void>;
};
type Prepared = Instruction | undefined;
export type SubmitPosting = (build: () => Prepared | Promise<Prepared>) => void;
type Pending = Instruction & { key: string };

const desks = {
  trade: ["Trade", "trade records"],
  collection: ["Collection", "collections"],
  approval: ["Approval", "the approval queue"],
  receive: ["Receive", "goods receipts"],
  seal: ["Seal", "bag records"],
  return: ["Return", "return payments"],
  payout: ["Payout", "return payments"],
  exchange: ["Exchange", "exchanges"],
  staff: ["Staff access", "access and allocations"],
  shift: ["Shift", "shift status"],
  offline: ["Offline recovery", "allocations and conflicts"],
  representative: ["Route check", "checks"],
  agreement: ["Agreement", "agreements"],
  credit: ["Credit quotation", "credit quotations"],
  packing: ["Packing", "stock"],
  stock: ["Stock", "stock records"],
  requisition: ["Requisition", "requisitions"],
  plan: ["Supply plan", "the supply plan"],
  sample: ["Sample check", "checks"],
  bank: ["Supplier bank", "bank records"],
  statement: ["Bank", "statement matches"],
  sign: ["Merchant sign", "payees"],
  familyAccess: ["Family access", "recovery cases"],
  settlement: ["Settlement", "customer balances"],
  ledger: ["Supplier ledger", "the supplier ledger"],
  curriculum: ["Booklist", "booklists"],
  school: ["School setup", "schools"],
} as const;

export function useDeskPosting(desk: keyof typeof desks) {
  const [name, report] = desks[desk];
  const { run, busy, alert, setError } = useTask();
  const [pending, recover] = useState<Pending>();
  const [needsVerification, verify] = useState(false);
  const [readback, requireRead] = useState<{ read: Read }>();
  const warning = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!busy && warning.current?.querySelector('[role="alert"]'))
      warning.current.focus();
  }, [busy, pending, readback]);

  // Retain an uncertain instruction only in the active staff screen. After a
  // known commit, the only remaining operation is to fetch the updated report.
  async function post(request: Pending) {
    const { op, saved, read, rejected, checkExchange, ...options } = request;
    let result;
    try {
      result = await call(op, options);
    } catch (error: any) {
      if (
        !error.status ||
        error.status >= 500 ||
        [408, 429].includes(error.status)
      ) {
        recover(request);
        return;
      }
      if (
        // An expired session check runs before the original posting can be
        // looked up. Do not unlock any pending desk for a new instruction.
        ((pending && desk !== "staff" && desk !== "offline") ||
          desk === "statement" ||
          desk === "payout" ||
          desk === "approval" ||
          desk === "sign" ||
          desk === "settlement" ||
          desk === "familyAccess") &&
        error.code === "FRESH_MFA_REQUIRED"
      ) {
        recover(request);
        verify(true);
        return;
      }
      // Verification happens before the server can check the earlier key.
      // Keep the original command while the operator renews that session.
      if (
        (desk === "offline" || desk === "staff") &&
        pending &&
        error.code === "FRESH_MFA_REQUIRED"
      ) {
        throw Error(
          desk === "staff"
            ? "Verify the administrator session above, then retry this same staff action."
            : "Verify the administrator session above, then retry this same recovery action.",
        );
      }
      recover(undefined);
      await rejected?.(error.code);
      throw error;
    }
    recover(undefined);
    requireRead({ read });
    saved(result);
    try {
      await read();
      requireRead(undefined);
    } catch {
      // The saved message and read-only refresh remain available.
    }
  }

  const submit: SubmitPosting = (build) => {
    if (pending || readback) return;
    run(async () => {
      const prepared = build();
      const instruction =
        prepared instanceof Promise ? await prepared : prepared;
      // Reading evidence may outlive the screen. A late fingerprint must
      // never start a command under the next staff session.
      if (prepared instanceof Promise && !warning.current?.isConnected) return;
      if (instruction) await post({ ...instruction, key: crypto.randomUUID() });
    });
  };

  const refresh = (load: Read) => {
    if (pending) return;
    run(async () => {
      await (readback?.read ?? load)();
      requireRead(undefined);
    });
  };

  const feedback = (
    <div className="stack" tabIndex={-1} ref={warning}>
      {alert}
      {pending && needsVerification && (
        <form
          className="stack"
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault();
            const otp = new FormData(event.currentTarget).get("otp");
            event.currentTarget.reset();
            run(async () => {
              await call("stepUp", { body: { otp } });
              // If the operator left this screen during verification, the
              // command must not continue under a subsequent session.
              if (!warning.current?.isConnected) return;
              verify(false);
              await post(pending);
            });
          }}
        >
          <p role="alert" className="note">
            Renew verification to check this same instruction.{" "}
            {desk === "familyAccess"
              ? "Check the original recovery case before issuing another code."
              : desk === "sign"
                ? "Check the sign register before proposing another change."
                : ["bank", "statement", "ledger", "payout", "approval", "settlement"].includes(desk)
                  ? "Do not repeat a payment."
                  : "Keep the original instruction until its status is known."}
          </p>
          <label>
            Fresh code for {name.toLowerCase()} verification
            <input
              name="otp"
              inputMode="numeric"
              required
              pattern="[0-9]{6}"
              autoComplete="one-time-code"
              disabled={busy}
            />
          </label>
          <button disabled={busy}>Verify and retry {name.toLowerCase()}</button>
        </form>
      )}
      {pending && !needsVerification && (
        <>
          <p role="alert" className="error">
            Confirmation unavailable. Retry the same instruction here. If you
            leave this screen, check the register before submitting again.
            {desk === "familyAccess" &&
              " Keep pickup paused and do not start another recovery request."}
            {desk === "requisition" &&
              " Do not send the books or place a second order while checking."}
            {desk === "exchange" &&
              " Do not collect or pay cash or hand over books again."}
            {(desk === "statement" ||
              desk === "bank" ||
              desk === "ledger" ||
              desk === "settlement" ||
              desk === "payout" ||
              desk === "approval") &&
              " Do not repeat any payment."}
          </p>
          {pending.checkExchange && (
            <button
              type="button"
              disabled={busy}
              onClick={() => run(async () => {
                if (await pending.checkExchange?.()) recover(undefined);
              })}
            >
              Check exchange status
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => post(pending))}
          >
            Retry {name.toLowerCase()} action
          </button>
        </>
      )}
      {readback && !busy && (
        <p role="alert" className="error">
          {name} action saved. Refresh {report} to see the latest records.
          {desk === "payout" && " Do not pay again."}
        </p>
      )}
    </div>
  );

  return {
    busy,
    setError,
    run,
    submit,
    refresh,
    feedback,
    pending: !!pending,
    locked: !!pending || !!readback,
  };
}
