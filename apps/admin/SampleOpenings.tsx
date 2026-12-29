import { requireExplicitAction } from "./explicitAction";
import { Scanner } from "./Scanner";
import React, { useState } from "react";
import type { SubmitPosting } from "./useDeskPosting";
import { stamp } from "../../packages/ui/shared";

const draftId=(task:{id:string;version:number})=>task.id+":"+task.version;

// An independent opening counts every line against the recorded contents and
// replaces the old seal. A failed check stays visible for a later recount.
export type Opening = {
  id: string;
  version: number;
  state: string;
  recipeId: string;
  bagId: string;
  requester: string;
  stage: string;
  loc: string;
  destination: string | null;
  members: string[];
  created: string;
  reviewer: string | null;
  recorded: string | null;
  reason: string | null;
  items: {
    skuId: string;
    title: string;
    quantity: number;
    edition?: string | null;
  }[];
};
type Props = {
  user: { role: string; userId: string };
  submit: SubmitPosting;
  load: () => Promise<void>;
  scanned?: string;
  onResult?: (state: string) => void;
};
export function SampleOpenings({
  items,
  ...props
}: Props & { items: Opening[] }) {
  const { scanned } = props;
  return (
    <details className="box" open={scanned ? true : undefined}>
      <summary>
        Independent sample openings ·{" "}
        {
          items.filter((x) => ["PENDING", "INVESTIGATE"].includes(x.state))
            .length
        }{" "}
        open
      </summary>
      <p>
        Open one bag from a sealed batch without selling it. A manager or
        administrator who did not pack the batch counts every line against the
        recorded contents, verifies the seal and applies a new seal. A failed
        check blocks the batch until a later check passes. A dispatch opening
        applies to one destination only.
      </p>
      {!items.length && <p>No sample openings.</p>}

      {items.map((task) => (
        <OpeningForm
          key={JSON.stringify([task.id, task.version, scanned])}
          task={task}
          {...props}
        />
      ))}
    </details>
  );
}

// A new revision requires a fresh attestation, count and seal.
function OpeningForm({
  task,
  user,
  scanned,
  submit,
  load,
  onResult,
}: Props & { task: Opening }) {
  const [bag, setBag] = useState("");
  const [seal, setSeal] = useState("");
  const [intact, setIntact] = useState(false);
  function selectBag(value: string) {
    setBag(value);
    setIntact(false);
    setSeal("");
  }
  const admin = user.role === "ADMIN";
  const canCheck =
    (admin || user.role === "MANAGER") &&
    task.requester !== user.userId &&
    ["PENDING", "INVESTIGATE"].includes(task.state);
  const canCancel =
    !scanned &&
    task.stage === "DISPATCH" &&
    ["PENDING", "PASSED"].includes(task.state) &&
    (admin || task.requester === user.userId);
  function send(
    e: React.FormEvent<HTMLFormElement>,
    op: "checkOpening" | "cancelOpening",
  ) {
    e.preventDefault();
    const f = e.currentTarget;
    submit(() => {
      const data = new FormData(f);
      const reason = String(data.get("reason") || "").trim();
      if (
        op === "cancelOpening" &&
        !confirm("Cancel this dispatch opening request?")
      )
        return;
      const body =
        op === "cancelOpening"
          ? { reason }
          : {
              bagId: scanned ?? bag.trim(),
              opened: true,
              intact: data.has("intact"),
              observed: task.items.map(({ skuId }) => {
                const raw = String(data.get("count:" + skuId) ?? "").trim();
                const quantity = Number(raw);
                if (
                  !raw ||
                  !Number.isInteger(quantity) ||
                  quantity < 0 ||
                  quantity > 100000
                )
                  throw Error("Count every line before submitting.");
                return { skuId, quantity };
              }),
              seal: seal.trim() || null,
              reason,
            };
      return {
        op,
        id: task.id,
        version: task.version,
        body,
        saved(result) {
          f.reset();
          selectBag("");
          onResult?.(result.state);
        },
        read: load,
        async rejected(code) {
          if (
            [
              "STALE_VERSION",
              "BAG_CONFLICT",
              "ALREADY_VERIFIED",
              "CHECK_FAILED",
            ].includes(code)
          )
            await load();
        },
      };
    });
  }
  return (
    <article className="box stack" style={{ overflowWrap: "anywhere" }}>
      <b>
        {task.stage === "PACK" ? "Packed batch" : "Dispatch"} · {task.loc}{" "}
        {task.destination ? "→ " + task.destination : ""} · {task.state}
      </b>
      <small>
        {stamp(task.created)} · {task.requester} · sample bag {task.bagId} ·{" "}
        {task.members.length} bags in batch
        {!scanned && " · members " + task.members.join(", ")}
      </small>
      {task.reviewer && (
        <p>
          {task.reviewer} · {task.recorded && stamp(task.recorded)} ·{" "}
          {task.reason}
        </p>
      )}
      {task.state === "INVESTIGATE" && (
        <p>
          Last check failed. Count every line again, check the physical seal and
          use a new seal.
        </p>
      )}
      {task.state === "SENT" && <p>Dispatched after this opening passed.</p>}
      {canCheck && (
        <>
          <details>
            <summary>Check recorded contents</summary>
            {task.items.map((x) => (
              <p key={x.skuId}>
                {x.skuId} · {x.title} × {x.quantity} {x.edition}
              </p>
            ))}
          </details>
          <form onKeyDown={requireExplicitAction} className="stack" onSubmit={(e) => send(e, "checkOpening")}>
            {!scanned && (
              <>
                <Scanner
                  label="Scan sample bag"
                  photoLabel="Sample QR photo"
                  onStart={() => selectBag("")}
                  onCode={selectBag}
                />
                <label>
                  Sample bag ID
                  <input
                    required
                    autoComplete="off"
                    maxLength={100}
                    value={bag}
                    onChange={(e) => selectBag(e.target.value)}
                    placeholder="Scan or enter the chosen bag"
                  />
                </label>
              </>
            )}
            {task.items.map((x) => (
              <label key={JSON.stringify([bag, x.skuId])}>
                Count {x.skuId}
                <input
                  type="number"
                  min={0}
                  max={100000}
                  required
                  name={"count:" + x.skuId}
                  onChange={() => setIntact(false)}
                  autoComplete="off"
                />
              </label>
            ))}
            <label>
              <input type="checkbox" name="intact" autoComplete="off"
                checked={intact} onChange={(e) => setIntact(e.target.checked)} /> I
              verified the intact seal and counted every line.
            </label>
            <label>
              New seal ID
              <input
                autoComplete="off"
                value={seal}
                maxLength={100}
                onChange={(e) => setSeal(e.target.value)}
                placeholder="Required when the check passes"
              />
            </label>
            <div className="row">
              <Scanner
                label="Scan new seal QR"
                photoLabel="New seal photo"
                onStart={() => setSeal("")}
                onCode={setSeal}
              />
            </div>
            <label>
              Opening notes
              <input name="reason" required minLength={3} maxLength={300} />
            </label>
            <button>
              {task.state === "INVESTIGATE"
                ? "Record recount"
                : "Record independent opening"}
            </button>
          </form>
        </>
      )}
      {canCancel && (
        <details>
          <summary>Cancel dispatch opening</summary>
          <form onKeyDown={requireExplicitAction} className="stack" onSubmit={(e) => send(e, "cancelOpening")}>
            <label>
              Reason
              <input name="reason" required minLength={3} maxLength={300} />
            </label>
            <button>Cancel opening request</button>
          </form>
        </details>
      )}
    </article>
  );
}
