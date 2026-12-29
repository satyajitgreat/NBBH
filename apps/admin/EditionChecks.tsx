import { requireExplicitAction } from "./explicitAction";
import React, { useState } from "react";
import { call } from "../../packages/api-client";
import { money, stamp, useTask } from "../../packages/ui/shared";

const labels: Record<string, string> = {
  title: "List title",
  edition: "List edition",
  copyEdition: "Copy marking",
  pricePaise: "Price",
  quantity: "Copies",
  missingEdition: "No edition in published record",
};
type Line = {
  title: string;
  edition: string | null;
  pricePaise: number;
  quantity: number;
};
type Observation = {
  id: string;
  sku: string;
  recipe: string;
  maker: string;
  recorded: string;
  outcome: string;
  differences: string[];
  snapshot: Line;
  evidence: Line & { copyRef: string; copyEdition: string; listRef: string };
  accepted: boolean | null;
  reason: string | null;
  reviewer: string | null;
  decided: string | null;
};
const describe = (x: Line) =>
  [
    x.title,
    x.edition ?? "Edition missing",
    money(x.pricePaise),
    x.quantity + " copies",
  ].join(" · ");

export function CompareCopy({ sku, recipe }: { sku: string; recipe: string }) {
  const { busy, run, alert } = useTask();
  const [saved, setSaved] = useState("");
  const attempt = React.useRef({ signature: "", key: "" });
  return (
    <details>
      <summary>Compare original list and physical copy</summary>
      <form
        className="stack"
        onChange={() => setSaved("")}
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const values = Object.fromEntries(new FormData(form));
          const body = {
            ...values,
            recipe,
            quantity: Number(values.quantity),
            pricePaise: Number(values.pricePaise),
          };
          const signature = JSON.stringify([sku, body]);
          if (attempt.current.signature !== signature)
            attempt.current = { signature, key: crypto.randomUUID() };
          run(async () => {
            const result = await call("observeEdition", {
              id: sku,
              body,
              key: attempt.current.key,
            });
            attempt.current = { signature: "", key: "" };
            form.reset();
            setSaved(result.status + " · " + result.id);
          });
        }}
      >
        <fieldset className="stack" disabled={busy}>
          <small>
            Transcribe the original page and the marking on one copy. This
            records evidence only. Leave out student details.
          </small>
          <label>
            Original list reference and page
            <input required minLength={3} maxLength={120} name="listRef" />
          </label>
          <label>
            Title on original list
            <input required maxLength={200} name="title" />
          </label>
          <label>
            Edition on original list
            <input required maxLength={100} name="edition" />
          </label>
          <label>
            Listed copies
            <input
              type="number"
              min={1}
              max={100000}
              required
              name="quantity"
            />
          </label>
          <label>
            Listed unit price in paise
            <input
              type="number"
              min={0}
              max={1e12}
              required
              name="pricePaise"
            />
          </label>
          <label>
            Physical copy reference
            <input required minLength={3} maxLength={120} name="copyRef" />
          </label>
          <label>
            Edition printed on copy
            <input required maxLength={100} name="copyEdition" />
          </label>
          <button disabled={busy}>Record comparison</button>
        </fieldset>
        {alert}
        {saved && (
          <p role="status">Recorded for independent review · {saved}</p>
        )}
      </form>
    </details>
  );
}

export function EditionChecks({ userId }: { userId: string }) {
  const [items, set] = useState<Observation[]>();
  const [cursor, more] = useState<string | null>(null);
  const [sku, choose] = useState("");
  const [scope, filter] = useState("pending");
  const { busy, run, alert } = useTask();
  async function load(after?: string) {
    const result = await call("editionChecks", {
      query: {
        scope,
        ...(sku.trim() ? { skuId: sku.trim() } : {}),
        ...(after ? { cursor: after } : {}),
      },
    });
    set((old) => (after ? [...(old ?? []), ...result.items] : result.items));
    more(result.nextCursor);
  }
  return (
    <details className="box">
      <summary>Review catalogue evidence</summary>
      <p>
        Check the original page and marked copy independently. Missing editions
        and differences cannot be verified. Record a new comparison to correct
        transcription errors.
      </p>
      <form
        className="stack"
        onChange={() => {
          set(undefined);
          more(null);
        }}
        onSubmit={(e) => {
          e.preventDefault();
          run(() => load());
        }}
      >
        <label>
          Filter evidence by SKU
          <input
            value={sku}
            disabled={busy}
            onChange={(e) => choose(e.target.value)}
            maxLength={100}
          />
        </label>
        <label>
          Review status
          <select
            disabled={busy}
            value={scope}
            onChange={(e) => filter(e.target.value)}
          >
            <option value="pending">Awaiting review</option>
            <option value="all">All comparisons</option>
          </select>
        </label>
        <button disabled={busy}>Load comparisons</button>
      </form>
      {items?.length === 0 && <p>No matching comparisons.</p>}
      {items?.map((x) => (
        <article
          key={x.id}
          className="line stack"
          style={{ overflowWrap: "anywhere" }}
        >
          <b>
            {x.sku} · {x.recipe} · {x.outcome}
          </b>
          <small>
            {x.id} · {x.maker} · {stamp(x.recorded)}
          </small>
          <span>Published · {describe(x.snapshot)}</span>
          <span>
            List {x.evidence.listRef} · {describe(x.evidence)}
          </span>
          <span>
            Copy {x.evidence.copyRef} · {x.evidence.copyEdition}
          </span>
          {!!x.differences.length && (
            <strong>
              {x.differences.map((k) => labels[k] ?? k).join(" · ")}
            </strong>
          )}
          {x.decided ? (
            <p>
              {x.accepted ? "Verified" : "Declined"} · {x.reviewer} ·{" "}
              {stamp(x.decided)} · {x.reason}
            </p>
          ) : x.maker === userId ? (
            <p>Another administrator must review this comparison.</p>
          ) : (
            <form
              onKeyDown={requireExplicitAction}
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                run(async () => {
                  await call("reviewEdition", {
                    id: x.id,
                    body: {
                      accepted: data.get("decision") === "verify",
                      reason: data.get("reason"),
                    },
                  });
                  await load();
                });
              }}
            >
              <label>
                Evidence decision
                <select disabled={busy} name="decision" defaultValue="" required onChange={e => {
                  const reason = e.currentTarget.form?.querySelector<HTMLInputElement>('input[name="reason"]');
                  if (reason) reason.value = "";
                }}>
                  <option value="">Choose decision</option>
                  {x.outcome === "MATCH" && (
                    <option value="verify">Verify this copy and list</option>
                  )}
                  <option value="decline">
                    Decline and document follow-up
                  </option>
                </select>
              </label>
              <label>
                Independent evidence and follow-up
                <input disabled={busy} name="reason" minLength={8} maxLength={150} required />
              </label>
              <button disabled={busy}>Save evidence decision</button>
            </form>
          )}
        </article>
      ))}
      {cursor && (
        <button disabled={busy} onClick={() => run(() => load(cursor))}>
          More comparisons
        </button>
      )}
      {alert}
    </details>
  );
}
