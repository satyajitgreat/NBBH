import { requireExplicitAction } from "./explicitAction";
import React, { useState, useEffect } from "react";
import { call } from "../../packages/api-client/browser";
import {
  initialExclusions,
  selectionTotals,
} from "../../packages/booklistTotals";
import { useDeskPosting } from "./useDeskPosting";
import { money } from "../../packages/ui/shared";

type Item = {
  skuId: string;
  quantity: number;
  edition: string;
  optional: boolean;
};
const blank = (): Item => ({
  skuId: "",
  quantity: 1,
  edition: "",
  optional: false,
});
const describe = (r: any) =>
  [
    r.eventId,
    r.detail.academicYear,
    "Class " + r.detail.classLabel,
    r.detail.section,
    r.detail.language2,
    r.detail.language3,
    r.detail.kind,
    "v" + (r.detail.recipeVersion ?? 1),
  ]
    .filter(Boolean)
    .join(" · ");
function Contents({ list }: { list: any }) {
  const base = selectionTotals(list.items, initialExclusions(list));
  return (
    <div className="stack">
      {list.items.map((x: any) => (
        <div className="line" key={x.skuId}>
          <b>
            {x.skuId} · {x.title}
          </b>
          <p>
            {x.quantity} × {money(x.pricePaise)} ·{" "}
            {x.edition || "Edition unspecified"}{" "}
            {x.optional ? "· Optional" : ""}
          </p>
        </div>
      ))}
      {base.skipped ? (
        <>
          <strong>Base set {money(base.total)}</strong>
          <span>Optional items {money(base.skippedPaise)}</span>
          <span>
            With all optional items {money(base.total + base.skippedPaise)}
          </span>
          <small>Families choose optional titles separately.</small>
        </>
      ) : (
        <strong>Set total {money(base.total)}</strong>
      )}
    </div>
  );
}
export function Curriculum({ user }: { user: string }) {
  const { busy, run, submit, feedback, pending, locked, refresh } =
    useDeskPosting("curriculum");
  const [data, set] = useState<any>(),
    [events, schools] = useState<any[]>([]);
  const [editing, edit] = useState<any>(),
    [items, lines] = useState<Item[]>([blank()]);
  const [paste, source] = useState(""),
    [message, notify] = useState("");
  const reload = async () => set(await call("curriculum"));
  useEffect(() => {
    run(async () => {
      schools((await call("serviceEvents")).items);
      await reload();
    });
  }, []);
  function start(row: any) {
    edit(row);
    source("");
    notify("");
    lines(
      row.detail?.items.map((x: any) => ({
        skuId: x.skuId,
        quantity: x.quantity,
        edition: x.edition ?? "",
        optional: !!x.optional,
      })) ?? [blank()],
    );
    window.scrollTo(0, 0);
  }
  function patch(i: number, change: Partial<Item>) {
    lines(items.map((x, k) => (k === i ? { ...x, ...change } : x)));
  }
  const d = editing?.detail;
  return (
    <fieldset disabled={busy} className="stack">
      <h2>School booklists</h2>
      <button
        className="light"
        disabled={pending}
        onClick={() => refresh(reload)}
      >
        Refresh
      </button>
      {feedback}
      <fieldset className="stack" disabled={locked}>
        {message && <p role="status">{message}</p>}
        {editing ? (
          <form onKeyDown={requireExplicitAction}
            key={editing.id ?? "new"}
            className="box stack"
            onSubmit={(e) => {
              e.preventDefault();
              const f = e.currentTarget,
                fields: any = Object.fromEntries(new FormData(f));
              for (const name of ["section", "language2", "language3"])
                fields[name] = fields[name].trim() || null;
              const body = {
                ...fields,
                eventId: editing.eventId ?? fields.eventId,
                previous: editing.id ?? null,
                items,
              };
              notify("");
              submit(() => ({
                op: "proposeRecipe",
                body,
                saved: () => {
                  edit(undefined);
                  notify("Booklist submitted for independent review.");
                },
                rejected: async (code) => {
                  if (code === "CATALOGUE_COST_MISSING")
                    throw Error(
                      "A title has no purchase cost. Complete its entry in Imports before publishing this list.",
                    );
                },
                read: reload,
              }));
            }}
          >
            <h3>
              {editing.id ? "Revise " + describe(editing) : "New booklist"}
            </h3>
            <label>
              School event
              <select
                name="eventId"
                required
                defaultValue={editing.eventId ?? ""}
                disabled={!!editing.id}
              >
                <option value="">Choose school</option>
                {events.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                    {x.active ? "" : " · Paused"}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Academic year
              <input
                name="academicYear"
                placeholder="2026-27"
                required
                defaultValue={d?.academicYear}
              />
            </label>
            <label>
              Class name
              <input name="classLabel" required defaultValue={d?.classLabel} />
            </label>
            <label>
              Section (optional)
              <input name="section" defaultValue={d?.section ?? ""} />
            </label>
            <label>
              Second language (if assigned)
              <input name="language2" defaultValue={d?.language2 ?? ""} />
            </label>
            <label>
              Third language (if assigned)
              <input name="language3" defaultValue={d?.language3 ?? ""} />
            </label>
            <label>
              Set type
              <select name="kind" defaultValue={d?.kind ?? "COMBINED"}>
                <option value="COMBINED">Combined</option>
                <option value="BOOKS">Books only</option>
                <option value="STATIONERY">Stationery only</option>
              </select>
            </label>
            <details>
              <summary>Paste spreadsheet rows</summary>
              <p>
                Paste four tab-separated columns without headers. Use SKU,
                units, edition and optional (yes or no).
              </p>
              <textarea
                aria-label="Spreadsheet rows"
                rows={5}
                value={paste}
                onChange={(e) => source(e.target.value)}
              />
              <button
                type="button"
                onClick={() =>
                  run(async () => {
                    const parsed = paste
                      .trim()
                      .split(/\r?\n/)
                      .map((line, i) => {
                        const [skuId, n, edition, optional, ...extra] = line
                          .split("\t")
                          .map((x) => x.trim());
                        if (
                          extra.length ||
                          !skuId ||
                          !edition ||
                          !/^([1-9]\d?|100)$/.test(n) ||
                          !/^yes$|^no$/i.test(optional)
                        )
                          throw Error("Check spreadsheet row " + (i + 1));
                        return {
                          skuId,
                          quantity: Number(n),
                          edition,
                          optional: optional.toLowerCase() === "yes",
                        };
                      });
                    if (
                      parsed.length > 100 ||
                      new Set(parsed.map((x) => x.skuId)).size !== parsed.length
                    )
                      throw Error("Use up to 100 unique SKUs.");
                    if (confirm("Replace the current draft items?"))
                      lines(parsed);
                  })
                }
              >
                Use pasted rows
              </button>
            </details>
            {items.map((x, i) => (
              <div className="box stack" key={i}>
                <label>
                  SKU {i + 1}
                  <input
                    required
                    value={x.skuId}
                    onChange={(e) => patch(i, { skuId: e.target.value })}
                  />
                </label>
                <label>
                  Copies {i + 1}
                  <input
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={x.quantity || ""}
                    onChange={(e) =>
                      patch(i, { quantity: Number(e.target.value) })
                    }
                  />
                </label>
                <label>
                  Edition or specification {i + 1}
                  <input
                    required
                    value={x.edition}
                    onChange={(e) => patch(i, { edition: e.target.value })}
                  />
                </label>
                <label className="actions">
                  <input
                    type="checkbox"
                    checked={x.optional}
                    onChange={(e) => patch(i, { optional: e.target.checked })}
                  />
                  Optional item
                </label>
                {items.length > 1 && (
                  <button
                    type="button"
                    className="light"
                    onClick={() => lines(items.filter((_, k) => i !== k))}
                  >
                    Remove line {i + 1}
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              className="light"
              disabled={items.length >= 100}
              onClick={() => lines([...items, blank()])}
            >
              Add item
            </button>
            <label>
              Proposal reason
              <input name="reason" required minLength={3} />
            </label>
            <button>Submit booklist</button>
            <button
              type="button"
              className="light"
              onClick={() => edit(undefined)}
            >
              Cancel editing
            </button>
          </form>
        ) : (
          data && (
            <>
              <div className="actions">
                <button onClick={() => start({})}>New booklist</button>
              </div>
              <h3>Awaiting review</h3>
              {data.proposals
                .filter((x: any) => x.approved === null)
                .map((x: any) => {
                  const prior = data.recipes.find(
                    (r: any) => r.id === x.previous,
                  );
                  return (
                    <section key={x.id} className="box stack">
                      <b>{describe(x)}</b>
                      <p>
                        {x.proposer} · {x.reason}
                      </p>
                      {prior && (
                        <details>
                          <summary>Previous version</summary>
                          <Contents list={prior.detail} />
                        </details>
                      )}
                      <Contents list={x.detail} />
                      {x.proposer !== user && (
                        <form onKeyDown={requireExplicitAction}
                          className="stack"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const fields = new FormData(e.currentTarget);
                            const approve = fields.get("decision") === "yes";
                            if (
                              !confirm(
                                approve
                                  ? "Publish these exact editions and quantities?"
                                  : "Decline this revision?",
                              )
                            )
                              return;
                            notify("");
                            submit(() => ({
                              op: "decideRecipe",
                              id: x.id,
                              version: x.version,
                              body: { approve, reason: fields.get("reason") },
                              saved: () =>
                                notify(
                                  approve
                                    ? "Booklist published."
                                    : "Revision declined.",
                                ),
                              read: reload,
                            }));
                          }}
                        >
                          <label>
                            Booklist decision
                            <select required name="decision" defaultValue="">
                              <option value="">Choose</option>
                              <option value="yes">Publish</option>
                              <option value="no">Decline</option>
                            </select>
                          </label>
                          <label>
                            Review reason
                            <input name="reason" required minLength={3} />
                          </label>
                          <button>Confirm booklist decision</button>
                        </form>
                      )}
                    </section>
                  );
                })}
              <h3>Published sets</h3>
              {data.recipes
                .filter((r: any) => !r.successor)
                .map((r: any) => (
                  <details className="box" key={r.id}>
                    <summary>{describe(r)}</summary>
                    <p style={{ overflowWrap: "anywhere" }}>
                      Packing ID · {r.id}
                    </p>
                    <Contents list={r.detail} />
                    <button onClick={() => start(r)}>Revise booklist</button>
                  </details>
                ))}
              <details>
                <summary>Review history</summary>
                {data.proposals
                  .filter((x: any) => x.approved !== null)
                  .map((x: any) => (
                    <div className="box" key={x.id}>
                      <b>
                        {describe(x)} · {x.approved ? "Approved" : "Declined"}
                      </b>
                      <p>
                        {x.proposer} · {x.reason}
                      </p>
                      <p>
                        {x.reviewer} · {x.decision}
                      </p>
                      <Contents list={x.detail} />
                    </div>
                  ))}
              </details>
            </>
          )
        )}
      </fieldset>
    </fieldset>
  );
}
