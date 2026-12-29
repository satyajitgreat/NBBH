import React, { useState, useEffect } from "react";
import { call } from "../../packages/api-client";
import { useTask } from "../../packages/ui/shared";

export function CheckPayee() {
  const [data, set] = useState<any>(),
    { run, busy, alert } = useTask();
  async function refresh() {
    set(undefined);
    set(await call("payeeStatus"));
  }
  useEffect(() => {
    run(refresh);
  }, []);
  return (
    <details className="box" open={data?.status !== "VERIFIED" && data?.status !== "UNCONFIGURED"}>
      <summary>
        Physical UPI sign · {data?.label} ·{" "}
        {data?.status ?? "Check unavailable"}
      </summary>
      <p>
        Live UPI collection is disabled. Check the displayed address at opening
        and every staff change.
      </p>
      {alert}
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
            autoComplete="off"
            onSubmit={(e) => {
              e.preventDefault();
              const f = e.currentTarget,
                address = new FormData(f).get("address");
              run(async () => {
                set(undefined);
                const result = await call("verifyPayee", {
                  body: { proposal: data.proposal, address },
                });
                f.reset();
                set(result);
              });
            }}
          >
            <label>
              Address read from physical QR
              <input name="address" placeholder="name@bank" required />
            </label>
            <button disabled={busy}>Verify physical sign</button>
          </form>
        )
      )}
    </details>
  );
}
export function Payees({user}: {user:string}) {
  const [desk, set] = useState<any>(),
    { run, busy, alert } = useTask();
  async function refresh() {
    set(await call("payeeDesk"));
  }
  return (
    <details className="box">
      <summary>UPI signs and investigations</summary>
      <p>
        Verify the bank record independently. A sign check cannot enable digital
        collection. Use references only and keep bank credentials out of this
        form.
      </p>
      <fieldset disabled={busy} className="stack">
        <button onClick={() => run(refresh)}>Refresh payees</button>
        {alert}
        {desk && (
          <>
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
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const body = Object.fromEntries(
                        new FormData(e.currentTarget),
                      );
                      run(async () => {
                        await call("clearPayeeHold", { id: x.id, body });
                        await refresh();
                      });
                    }}
                  >
                    <label>
                      Investigation record
                      <input required name="reference" />
                    </label>
                    <label>
                      How was the sign corrected?
                      <textarea required name="reason" />
                    </label>
                    <button>Close incident and require new checks</button>
                  </form>
                )}
              </section>
            ))}
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                const f = e.currentTarget,
                  b = Object.fromEntries(new FormData(f)),
                  previous =
                    desk.items.find(
                      (p: any) => p.active && p.loc === b.locationId,
                    )?.id ?? null;
                run(async () => {
                  await call("proposePayee", { body: { ...b, previous } });
                  f.reset();
                  await refresh();
                });
              }}
            >
              <label>
                Sign location
                <input name="locationId" required />
              </label>
              <label>
                Merchant name
                <input name="label" required />
              </label>
              <label>
                Merchant UPI address
                <input required name="address" />
              </label>
              <label>
                Bank confirmation reference
                <input required name="reference" />
              </label>
              <label>
                Change reason
                <textarea name="reason" required />
              </label>
              <button>Propose merchant address</button>
            </form>
            {desk.items.map((x: any) => (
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
                  <p>Another administrator must verify this merchant address.</p>
                ) : (
                  [true, false].map((approve) => (
                    <button
                      key={String(approve)}
                      onClick={() => {
                        const reason = prompt(
                          "Record the result of your independent bank verification",
                        );
                        if (reason)
                          run(async () => {
                            await call("decidePayee", {
                              id: x.id,
                              body: { approve, reason },
                            });
                            await refresh();
                          });
                      }}
                    >
                      {approve ? "Approve merchant" : "Decline merchant"}
                    </button>
                  ))
                )}
              </section>
            ))}
          </>
        )}
      </fieldset>
    </details>
  );
}
