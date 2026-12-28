import React, { useRef, useState } from "react";
import { call } from "../../packages/api-client/browser";
import { money, useTask } from "../../packages/ui/shared";

type Kind = "handover" | "issuePickup";
type Reference = { id: string; key: string; kind: Kind };
type Recovery = Reference & { unseen?: boolean; confirmation?: string };

export type ReleaseAction = (
  kind: Kind,
  ticket: { id: string; version: number },
  body: unknown,
) => Promise<any>;

export function familyConfirmation(result: { invoiceNumber: string; state: string }) {
  return "Invoice #" + result.invoiceNumber + " · " +
    (result.state === "CLOSED"
      ? "All items collected. Do not issue again."
      : "Partial handover recorded. Ask the family for a new code for the remaining items.");
}

// Keep the reference at desk level while the operator switches between Orders
// and Hand over. Never keep the scanned proof, request body or raw status reply.
export function useHandoverRecovery() {
  const [pending, setPending] = useState<Recovery>();
  const sending = useRef(false);
  const { run, busy, alert, setError } = useTask();

  const submit: ReleaseAction = async (kind, { id, version }, body) => {
    if (sending.current || pending)
      throw Error("Check the previous handover before issuing books.");
    const key = crypto.randomUUID();
    sending.current = true;
    try {
      return await call(kind, { id, version, body, key });
    } catch (e: any) {
      if (!e.status || e.status >= 500 || e.status === 408 || e.status === 429) {
        setPending({ id, kind, key });
      }
      throw e;
    } finally {
      sending.current = false;
    }
  };

  async function check(ref: Reference) {
    const { state, result } = await call("command", { id: ref.key });
    if (state === "NOT_SEEN") {
      setPending({ ...ref, unseen: true });
      return;
    }
    const family = ref.kind === "handover";
    if (state !== "SUCCEEDED" || result?.id !== ref.id ||
        typeof result.invoiceNumber !== "string" || !result.invoiceNumber ||
        !["PART_RELEASED", family ? "CLOSED" : "ISSUED"].includes(result.state))
      throw Error("Cannot match this handover. Keep the books aside and check with a supervisor.");
    let confirmation = family
      ? familyConfirmation(result)
      : "Invoice #" + result.invoiceNumber + " · " +
        (result.state === "ISSUED"
          ? "Handover recorded. Do not issue again."
          : "Partial handover recorded. Do not issue these copies again. The original cashier can replace a lost code.");
    if (!family && Number.isSafeInteger(result.remainingPaise))
      confirmation += " Prepaid balance " + money(result.remainingPaise) + ".";
    setPending({ ...ref, confirmation });
  }

  function finish() {
    setError("");
    setPending(undefined);
  }

  const panel = pending && (
    <fieldset disabled={busy} className="box stack">
      <h2>Handover status</h2>
      <small>{pending.kind === "handover" ? "Order" : "Invoice"} · {pending.id}</small>
      {pending.confirmation ? (
        <>
          <p role="status" className="note">{pending.confirmation}</p>
          <button onClick={finish}>Finish status check</button>
        </>
      ) : (
        <>
          <p role="alert" className="error">
            Confirmation unavailable. Keep the books aside. Do not issue any copies again.
          </p>
          {alert}
          <button onClick={() => run(() => check(pending))}>Check handover status</button>
          {pending.unseen && (
            <>
              <p>
                No record yet. The request may still be processing. Check again or
                verify the unissued stock and recheck the original customer code.
              </p>
              <button className="light" onClick={finish}>Return to code check</button>
            </>
          )}
        </>
      )}
    </fieldset>
  );
  return { submit, panel };
}
