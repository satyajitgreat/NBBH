import { ColumnMap } from "./ColumnMap";
import React, { useEffect, useRef, useState } from "react";
import { call } from "../../packages/api-client/browser";
import type { ImportSummary } from "../../packages/contracts/catalogue";
import { useTask } from "../../packages/ui/shared";
import {
  CatalogueCheck,
  PublisherDirectory,
  basic,
  full,
  advice,
  type Check,
} from "./CatalogueCheck";

type Saved = { id: string; version: number };
type Revision = {
  version: number;
  original: string;
  reason: string;
  author: string;
  hash: string;
};
type Review = { id: string; posted: boolean; items: Revision[] };
export function Imports({ user, admin }: { user: string; admin: boolean }) {
  const [list, setList] = useState<ImportSummary[]>([]);
  const [review, show] = useState<Review>(),
    [csv, setCsv] = useState(""),
    [reason, setReason] = useState("");
  const [base, setBase] = useState(0),
    [message, notify] = useState("");
  const [plan, check] = useState<Check>(),
    [confirmed, confirmTerms] = useState(false);
  const [generation, refreshDirectory] = useState(0);
  const { busy, run, alert } = useTask();
  const [after, setAfter] = useState<string | null>(null);
  const [reopen, setReopen] = useState<Saved>();
  const pending = useRef<{ input: string; key: string } | null>(null);

  async function load(cursor?: string) {
    const query: Record<string, string> = { view: "summary" };
    if (cursor) query.after = cursor;
    const page = await call("imports", { query });
    const rows: ImportSummary[] = page.items.map((row: any) => ({
      id: row.id,
      uid: row.uid,
      version: row.version,
      // An older API can still return title rows during an upgrade.
      titleCount: row.titleCount ?? row.items.length,
    }));
    setList((current) => (cursor ? [...current, ...rows] : rows));
    setAfter(page.nextCursor ?? null);
  }

  async function refreshAfterWrite() {
    try {
      await load();
    } catch {
      setList([]);
      setAfter(null);
      throw Error(
        "The batch list is unavailable. Refresh batches to see the latest revisions.",
      );
    }
  }

  async function submit(
    op: "stage" | "reviseImport" | "publish",
    options: { id?: string; version?: number; body: object },
  ) {
    // Keep only the current request in this editor. Never write the CSV,
    // barcodes or purchase costs to browser storage.
    const input = JSON.stringify([op, options]);
    if (pending.current?.input !== input) {
      pending.current = { input, key: crypto.randomUUID() };
    }
    try {
      const result = await call(op, { ...options, key: pending.current.key });
      pending.current = null;
      return result;
    } catch (error: any) {
      if (!error.status || error.status >= 500) {
        throw Error(
          "No confirmation received. Retry the same action without changing the batch, or refresh batches to check its status.",
        );
      }
      pending.current = null;
      throw error;
    }
  }

  async function openSaved(saved: Saved) {
    try {
      await open(saved.id);
    } catch {
      setReopen(saved);
      notify(
        "Revision " +
          saved.version +
          " was saved. Open the saved revision to reload the catalogue checks.",
      );
      return;
    }
    notify("Saved revision " + saved.version);
    await refreshAfterWrite();
  }
  useEffect(() => {
    run(load);
  }, []);
  const latest = review?.items[0];
  const dirty = review
    ? csv !== review.items.find((x) => x.version === base)?.original
    : !!csv;
  async function open(id: string, retain = false) {
    check(undefined);
    confirmTerms(false);
    const data: Review = await call("importHistory", { id });
    setReopen(undefined);
    notify("");
    show(data);
    if (!retain) {
      pending.current = null;
      setCsv(data.items[0].original);
      setBase(data.items[0].version);
      setReason("");
    }
    if (admin && !data.posted) {
      const review: Check = await call("checkImport", { id });
      if (review.version !== data.items[0].version)
        throw Error(
          "Revision changed. Open this batch again to see the latest source.",
        );
      check(review);
    }
  }
  function discard() {
    return !dirty || confirm("Discard unsaved changes?");
  }
  return (
    <fieldset className="box stack" disabled={busy}>
      <h2>Catalogue imports</h2>
      <p>
        Stage up to 5,000 titles per file. An administrator who took no part in
        editing must approve the exact revision. Receive stock separately.
      </p>
      {admin && (
        <PublisherDirectory
          key={generation}
          open={(id) => {
            if (discard()) run(() => open(id));
          }}
        />
      )}
      <div className="actions">
        <button
          onClick={() => {
            if (discard()) {
              pending.current = null;
              show(undefined);
              setReopen(undefined);
              check(undefined);
              confirmTerms(false);
              setCsv("");
              setReason("");
              notify("");
            }
          }}
        >
          New import
        </button>
        <button className="light" onClick={() => run(load)}>
          Refresh batches
        </button>
        <a
          download={
            admin ? "NBBH-publisher-catalogue.csv" : "NBBH-title-list.csv"
          }
          href={
            "data:text/csv;charset=utf-8," +
            encodeURIComponent("\uFEFF" + (admin ? full : basic) + "\r\n")
          }
        >
          Download CSV template
        </a>
      </div>
      {admin ? (
        <p>
          Use the complete template to register a publisher, add titles or fill
          missing costs on unused titles. Use the same publisher code and name
          on every line for that publisher. Use books, notebooks or stationery
          for the category.
        </p>
      ) : (
        <p>
          Use the four-column template. An administrator must complete purchase
          costs and barcodes separately.
        </p>
      )}
      <small>
        Enter whole paise, for example 19000 for ₹190. Format barcodes as text
        to keep leading zeroes. Save the file as UTF-8.
      </small>
      {list.map((x) => (
        <button
          key={x.id}
          onClick={() => {
            if (discard()) run(() => open(x.id));
          }}
        >
          Review {x.uid} · {x.titleCount} titles · v{x.version} ·{" "}
          {x.id.slice(0, 8)}
        </button>
      ))}
      {after && (
        <button className="light" onClick={() => run(() => load(after))}>
          More batches
        </button>
      )}
      {review && latest && (
        <>
          <h3>
            Revision {latest.version} {review.posted ? "· Published" : ""}
          </h3>
          {review.items.map((r) => (
            <details key={r.version}>
              <summary>
                v{r.version} · {r.author} · {r.reason}
              </summary>
              <small style={{ overflowWrap: "anywhere" }}>{r.hash}</small>
              <textarea
                readOnly
                aria-label={"Source " + r.version}
                rows={6}
                value={r.original}
              />
            </details>
          ))}
        </>
      )}
      {!reopen && !review?.posted && (
        <ColumnMap
          key={review?.id ?? "new"}
          apply={(value) => {
            if (discard()) {
              confirmTerms(false);
              setCsv(value);
            }
          }}
        />
      )}
      {!reopen && !review?.posted && (
        <label>
          Choose a CSV file
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              if (!file || !discard()) return;
              run(async () => {
                if (file.size > 1500000)
                  throw Error(
                    "Split this file into smaller batches below 1.5 MB.",
                  );
                const source = new TextDecoder("utf-8", { fatal: true }).decode(
                  await file.arrayBuffer(),
                );
                if (
                  source.length > 1200000 ||
                  new Blob([JSON.stringify({ csv: source })]).size > 1500000
                )
                  throw Error("Split this file into smaller batches.");
                confirmTerms(false);
                setCsv(source);
                notify(
                  "Loaded " + file.name + ". Check the contents before saving.",
                );
              });
            }}
          />
        </label>
      )}
      <label>
        Catalogue CSV
        <textarea
          rows={8}
          readOnly={review?.posted || !!reopen}
          placeholder={admin ? full : basic}
          value={csv}
          onChange={(e) => {
            confirmTerms(false);
            setCsv(e.target.value);
          }}
        />
      </label>
      {!reopen && review && !review.posted && (
        <label>
          Revision reason
          <input value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
      )}
      {alert}
      {message && <p role="status">{message}</p>}
      {reopen && (
        <button onClick={() => run(() => openSaved(reopen))}>
          Open saved revision
        </button>
      )}
      {!review?.posted && (
        <button
          disabled={
            !!reopen ||
            !csv ||
            !dirty ||
            (!!review && (reason.trim().length < 3 || base !== latest?.version))
          }
          onClick={() =>
            run(async () => {
              notify("");
              let saved: Saved;
              try {
                saved = review
                  ? await submit("reviseImport", {
                      id: review.id,
                      version: base,
                      body: { csv, reason },
                    })
                  : await submit("stage", { body: { csv } });
              } catch (e: any) {
                if (review && e.status === 412) {
                  await open(review.id, true);
                  notify(
                    "Another operator changed this batch. Your text is preserved. Compare the latest source before reapplying.",
                  );
                  return;
                }
                if (advice[e.code]) throw Error(advice[e.code]);
                throw e;
              }
              await openSaved(saved);
            })
          }
        >
          {review ? "Save revision" : "Stage for review"}
        </button>
      )}
      {!reopen &&
        review &&
        latest &&
        !review.posted &&
        base !== latest.version && (
          <button
            onClick={() => {
              if (
                confirm(
                  "Use your draft as a correction to revision " +
                    latest.version +
                    "?",
                )
              )
                setBase(latest.version);
            }}
          >
            Reapply my draft to latest revision
          </button>
        )}
      {admin &&
        !reopen &&
        review &&
        latest &&
        !review.posted &&
        !dirty &&
        base === latest.version && (
          <>
            <button
              className="light"
              onClick={() => run(() => open(review.id))}
            >
              Refresh catalogue checks
            </button>
            {plan && plan.version === latest.version && (
              <>
                <CatalogueCheck key={plan.reviewKey} plan={plan} />
                {review.items.some((x) => x.author === user) ? (
                  <p>A different administrator must publish this batch.</p>
                ) : (
                  !plan.issueCount && (
                    <>
                      <label className="actions">
                        <input
                          type="checkbox"
                          checked={confirmed}
                          onChange={(e) => confirmTerms(e.target.checked)}
                        />
                        I verified the publisher codes, prices and{" "}
                        {plan.extended
                          ? "purchase costs and barcodes"
                          : "title list"}{" "}
                        against the source.
                      </label>
                      <button
                        disabled={!confirmed}
                        onClick={() =>
                          run(async () => {
                            if (
                              !confirm(
                                "Publish revision " +
                                  latest.version +
                                  " with " +
                                  plan.rows.length +
                                  " titles?",
                              )
                            )
                              return;
                            try {
                              const result = await submit("publish", {
                                id: review.id,
                                version: latest.version,
                                body: { reviewKey: plan.reviewKey },
                              });
                              show(undefined);
                              check(undefined);
                              confirmTerms(false);
                              setCsv("");
                              setReason("");
                              notify(
                                "Published " +
                                  result.posted +
                                  (result.posted === 1
                                    ? " title."
                                    : " titles.") +
                                  " No stock has been received.",
                              );
                              refreshDirectory((n) => n + 1);
                              await refreshAfterWrite();
                            } catch (e: any) {
                              confirmTerms(false);
                              if (advice[e.code]) throw Error(advice[e.code]);
                              throw e;
                            }
                          })
                        }
                      >
                        Publish import
                      </button>
                    </>
                  )
                )}
              </>
            )}
          </>
        )}
    </fieldset>
  );
}
