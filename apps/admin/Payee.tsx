import { requireExplicitAction } from "./explicitAction";
import React, { useRef, useState, useEffect } from "react";
import { call } from "../../packages/api-client/browser";
import {
  currentSign,
  signResult,
  validSignAddress,
  type SignStatus,
} from "../../packages/payee-check";
import { useTask } from "../../packages/ui/shared";
import { useDeskPosting } from "./useDeskPosting";

export function CheckPayee() {
  const [data, set] = useState<SignStatus>(),
    [address, enter] = useState(""),
    uncertain = useRef<string | null>(null),
    { run, busy, alert } = useTask();
  async function refresh() {
    set(undefined);
    enter("");
    set(currentSign(await call("payeeStatus"), uncertain.current));
  }
  useEffect(() => {
    run(refresh);
  }, []);
  const status =
    data?.status === "VERIFIED" && address ? "CHECK_REQUIRED" : data?.status;
  return (
    <details
      className="box"
      open={status !== "VERIFIED" && status !== "UNCONFIGURED"}
    >
      <summary>
        Physical UPI sign · {data?.label} ·{" "}
        {status ?? (busy ? "Checking…" : "Sign check unavailable")}
      </summary>
      <p>
        Live UPI collection is disabled. Check the displayed address at opening
        and every staff change.
      </p>
      {alert}
      {!data && !busy && (
        <p role="alert">
          Keep the sign out of use. Refresh and check the physical address
          again.
        </p>
      )}
      <button disabled={busy} onClick={() => run(refresh)}>
        Refresh sign status
      </button>
      {data?.status === "BLOCKED" ? (
        <p role="alert">
          Remove the sign from use and notify an administrator. Every till must
          check again after investigation.
        </p>
      ) : (
        data?.proposal && (
          <form
            key={data.proposal}
            onKeyDown={requireExplicitAction}
            autoComplete="off"
            onSubmit={(e) => {
              e.preventDefault();
              if (!validSignAddress(address)) return;
              const proposal = data.proposal;
              run(async () => {
                uncertain.current = proposal;
                set(undefined);
                enter("");
                const result = await call("verifyPayee", {
                  body: { proposal, address: address.trim() },
                });
                set(signResult(result, proposal));
                uncertain.current = null;
              });
            }}
          >
            <label>
              Address read from physical QR
              <input
                name="address"
                placeholder="name@bank"
                maxLength={165}
                value={address}
                onChange={(e) => enter(e.target.value)}
                required
              />
            </label>
            <button disabled={busy || !validSignAddress(address)}>
              Verify physical sign
            </button>
          </form>
        )
      )}
    </details>
  );
}
export function Payees({ user }: { user: string }) {
  const [desk, set] = useState<any>(),
    [stale, setStale] = useState(false);
  const { busy, submit, locked, pending, refresh, feedback } =
    useDeskPosting("sign");
  async function load() {
    try {
      const result = await call("payeeDesk");
      set(result);
      setStale(false);
    } catch (error) {
      setStale(true);
      throw error;
    }
  }
  const active = new Map<string, string>();
  for (const x of desk?.items ?? []) if (x.active) active.set(x.loc, x.id);
  const blocked = busy || locked || stale;
  function send(
    op: "clearPayeeHold" | "proposePayee" | "decidePayee",
    body: unknown,
    id?: string,
    form?: HTMLFormElement,
  ) {
    if (blocked) return;
    submit(() => ({
      op,
      id,
      body,
      saved() {
        form?.reset();
      },
      read: load,
      async rejected(code) {
        if (
          [
            "PAYEE_CHANGED",
            "ALREADY_REVIEWED",
            "ALREADY_DECIDED",
            "UNKNOWN_CASE",
          ].includes(code)
        )
          await load();
      },
    }));
  }
  return (
    <details className="box">
      <summary>UPI signs and investigations</summary>
      <p>
        Verify the bank record independently. A sign check cannot enable digital
        collection. Use references only and keep bank credentials out of this
        form.
      </p>
      <button
        type="button"
        disabled={busy || pending}
        onClick={() => refresh(load)}
      >
        Refresh payees
      </button>
      {feedback}
      {stale && (
        <p role="alert">Refresh payees before acting on sign records.</p>
      )}
      {desk && (
        <fieldset disabled={blocked} className="stack">
          {desk.incidents.map((x: any) => (
            <section className="box" key={x.id}>
              <strong>
                {x.loc} · Address mismatch · {x.cashier} · {x.device}
              </strong>
              <p>{new Date(x.checked).toLocaleString()}</p>
              {x.reviewer ? (
                <p>
                  Investigated by {x.reviewer} · {x.reference} · {x.reason}
                </p>
              ) : (
                <form onKeyDown={requireExplicitAction}
                  autoComplete="off"
                  onSubmit={(e) => {
                    e.preventDefault();
                    send(
                      "clearPayeeHold",
                      Object.fromEntries(new FormData(e.currentTarget)),
                      x.id,
                      e.currentTarget,
                    );
                  }}
                >
                  <label>
                    Investigation record
                    <input
                      required
                      name="reference"
                      maxLength={100}
                      pattern="[A-Za-z0-9._\-]+"
                    />
                  </label>
                  <label>
                    How was the sign corrected?
                    <textarea
                      required
                      name="reason"
                      minLength={3}
                      maxLength={300}
                    />
                  </label>
                  <button>Close incident and require new checks</button>
                </form>
              )}
            </section>
          ))}
          <form onKeyDown={requireExplicitAction}
            className="stack"
            autoComplete="off"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const b = Object.fromEntries(new FormData(form));
              const field = form.elements.namedItem(
                "address",
              ) as HTMLInputElement;
              if (!validSignAddress(field.value)) {
                field.setCustomValidity(
                  "Enter the merchant address in name@bank format.",
                );
                field.reportValidity();
                return;
              }
              send(
                "proposePayee",
                { ...b, previous: active.get(String(b.locationId)) ?? null },
                undefined,
                form,
              );
            }}
          >
            <label>
              Sign location
              <input name="locationId" maxLength={100} required />
            </label>
            <label>
              Merchant name
              <input name="label" minLength={2} maxLength={100} required />
            </label>
            <label>
              Merchant UPI address
              <input
                required
                name="address"
                maxLength={165}
                onInput={(e) => e.currentTarget.setCustomValidity("")}
              />
            </label>
            <label>
              Bank confirmation reference
              <input
                required
                name="reference"
                maxLength={100}
                pattern="[A-Za-z0-9._\-]+"
              />
            </label>
            <label>
              Change reason
              <textarea name="reason" minLength={3} maxLength={300} required />
            </label>
            <button>Propose merchant address</button>
          </form>
          {desk.items.map((x: any) => {
            const superseded = (active.get(x.loc) ?? null) !== x.previous;
            return (
              <section className="box" key={x.id}>
                <strong>
                  {x.loc} · {x.label} · {x.address}
                </strong>
                <p>
                  {x.maker} · {x.reference} · {x.reason}
                </p>
                {x.reviewer ? (
                  <p>
                    {x.active ? "Active" : x.approved ? "Replaced" : "Declined"}{" "}
                    · {x.reviewer} · {x.decision}
                  </p>
                ) : x.maker === user ? (
                  <p>Another administrator must review this proposal.</p>
                ) : (
                  <>
                    {superseded && (
                      <p>
                        The active merchant changed. Decline this proposal and
                        check a new one.
                      </p>
                    )}
                    {[true, false].map((approve) => (
                      <button
                        key={String(approve)}
                        type="button"
                        disabled={approve && superseded}
                        onClick={() => {
                          const reason = prompt(
                            "Record the result of your independent bank verification",
                          );
                          if (reason)
                            send("decidePayee", { approve, reason }, x.id);
                        }}
                      >
                        {approve ? "Approve merchant" : "Decline merchant"}
                      </button>
                    ))}
                  </>
                )}
              </section>
            );
          })}
        </fieldset>
      )}
    </details>
  );
}
