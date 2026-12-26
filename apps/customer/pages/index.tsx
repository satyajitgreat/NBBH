import React, { useState, useEffect, useRef } from "react";
import {
  Header,
  Lines,
  useTask,
  stamp,
  money,
  explain,
} from "../../../packages/ui/shared";
import { call, Operation } from "../../../packages/api-client";
import { Books, Guide, Steps } from "../Family";
import {
  resolveList,
  currentQuote,
  classChoices,
  removedTitles,
  selectionTotals,
  listLabel as label,
  type Booklist,
} from "../selection";
const ref = "nbbh:order";
type FamilyOrder = {
  id: string;
  school: string;
  classLabel: string | null;
  language2: string | null;
  language3: string | null;
  createdAt: string;
  state: string;
};
const next: Record<string, string> = {
  DRAFT:
    "Review your selection and save your private restore secret before you submit.",
  REVISION_REQUIRED: "Review the new quote. Your items are not reserved yet.",
  SUBMITTED: "Waiting for school review.",
  IN_REVIEW: "A staff member is checking your order.",
  APPROVED: "Choose cash and pay the cashier before your hold ends.",
  FUNDED: "Cash received. Collect your items from the packing desk.",
  PART_RELEASED:
    "Some items remain. Generate a fresh code at your next pickup.",
  CLOSED: "All items collected. Check your invoice before leaving.",
  CANCELLED: "Order cancelled.",
  EXPIRED: "Hold expired. Contact the school desk.",
};
export default function Guest() {
  const [events, list] = useState<any[]>([]),
    [event, choose] = useState(""),
    [order, setOrder] = useState<any>(),
    [siblings, setSiblings] = useState<FamilyOrder[] | null>(null),
    [saved, setSaved] = useState(false),
    [recipes, load] = useState<Booklist[]>([]),
    [catalogue, catalogueState] = useState<
      "idle" | "loading" | "ready" | "failed"
    >("idle"),
    [reload, refresh] = useState(0),
    [editing, edit] = useState(false),
    [restoring, restore] = useState(false),
    [withdrawal, withdraw] = useState(false),
    [clearing, clear] = useState(false),
    [fetchFailed, markFailed] = useState(false),
    [variant, variantSet] = useState(""),
    [grade, change] = useState(""),
    [second, setSecond] = useState(""),
    [third, setThird] = useState(""),
    [exclude, omit] = useState<string[]>([]),
    [proof, show] = useState(""),
    [secret, save] = useState(""),
    [error, fail] = useState(""),
    [uncertain, pause] = useState(false),
    [ready, start] = useState(false);
  const { run, alert, busy, lock } = useTask();
  const seq = useRef(0);
  const quotePanel = useRef<HTMLDivElement>(null);
  const recovery = useRef<HTMLDetailsElement>(null);
  const cachedDraft = useRef<{ school: string; key: string } | null>(null);
  const privatePanel = useRef<HTMLDetailsElement>(null);
  const familyChannel = useRef<BroadcastChannel | null>(null);
  const leave = () => {
    try {
      sessionStorage.removeItem(ref);
    } catch {
      /* Storage disabled. */
    }
    location.replace("/");
  };
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel("nbbh-family");
    familyChannel.current = channel;
    channel.onmessage = ({ data }) => {
      if (data === "signed-out") leave();
      if (data?.changed || data?.replaced) setSiblings(null);
      if (order && data?.replaced === order.id) {
        save("");
        show("");
      }
    };
    return () => {
      familyChannel.current = null;
      channel.close();
    };
  }, [order?.id]);
  function notifyTabs(message: unknown) {
    // A second channel in this tab would also clear the secret we just issued.
    familyChannel.current?.postMessage(message);
  }
  function replaceSecret() {
    run(async () => {
      const x = await call("replaceRestoreSecret", {
        id: order.id,
        version: order.version,
      });
      accept({ ...order, version: x.version, secret: x.secret });
      show("");
      notifyTabs({ replaced: order.id });
      if (privatePanel.current) privatePanel.current.open = true;
    });
  }
  function listFamily() {
    run(async () => {
      setSaved(false);
      setSiblings(null);
      try {
        const rows = await call("familyOrders");
        setSiblings(rows.items);
      } catch (e: any) {
        if (e.status !== 401) throw e;
        if (order) {
          save("");
          show("");
          pause(true);
          throw Error("Session ended. Reopen your order to recover it.");
        }
        setSiblings([]);
      }
    });
  }
  function switchOrder(id: string) {
    if (secret && !saved) return;
    run(async () => {
      const selected = await call("track", { id });
      seq.current++;
      save("");
      show("");
      edit(false);
      clear(false);
      withdraw(false);
      setSaved(false);
      setSiblings(null);
      cachedDraft.current = null;
      refresh((n) => n + 1);
      accept(selected);
      window.scrollTo(0, 0);
    });
  }
  function accept(x: any) {
    pause(false);
    seq.current++;
    const { secret: privateValue, proof: pickup, ...record } = x;
    setSiblings(null);
    setOrder(record);
    try {
      sessionStorage.setItem(ref, x.id);
    } catch {
      restore(true);
    }
    choose(x.eventId);
    if (privateValue) {
      setSaved(false);
      save(privateValue);
    }
    if (pickup) show(pickup);
    fail("");
  }
  useEffect(() => {
    let live = true;
    async function init() {
      let id: string | null = null;
      try {
        id = sessionStorage.getItem(ref);
      } catch {
        if (live) restore(true);
      }
      try {
        const all = await call("events");
        if (!live) return;
        markFailed(false);
        list(all.items);
        const target = new URLSearchParams(location.search).get("event");
        if (target && all.items.some((e: any) => e.id === target))
          choose(target);
        if (id) {
          try {
            const x = await call("track", { id });
            if (live) accept(x);
          } catch {
            if (live) {
              fail(
                "We could not reopen this order. Retry or recover it with your private restore secret.",
              );
              if (recovery.current) recovery.current.open = true;
            }
          }
        }
      } catch (e) {
        if (live) {
          markFailed(true);
          fail("The school list could not be loaded. Please retry.");
        }
      } finally {
        if (live) start(true);
      }
    }
    init();
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    change("");
    variantSet("");
    setSecond("");
    setThird("");
    omit([]);
    load([]);
    catalogueState(event ? "loading" : "idle");
    if (!event) return;
    let live = true;
    call("catalogue", { id: event })
      .then((x) => {
        if (live) {
          load(x.items);
          catalogueState("ready");
        }
      })
      .catch((e) => {
        if (live) catalogueState("failed");
      });
    return () => {
      live = false;
    };
  }, [event, reload]);
  useEffect(() => {
    if (!order || ["CLOSED", "CANCELLED", "EXPIRED"].includes(order.state))
      return;
    let live = true,
      checking = false,
      cursor: string | undefined,
      lastRead = 0;
    async function checkOrder() {
      if (lock.current || checking) return;
      checking = true;
      const n = ++seq.current;
      try {
        const page = await call("guestUpdates", {
          query: cursor ? { cursor } : undefined,
        });
        if (!live || n !== seq.current || lock.current) return;
        // Poll the detail periodically even if the delivery worker is delayed.
        if (
          page.resetRequired ||
          Date.now() - lastRead >= 6000 ||
          page.items.some(
            (x: any) =>
              x.aggregateId === order.id && Number(x.revision) > order.version,
          )
        ) {
          const x = await call("track", { id: order.id });
          if (!live || n !== seq.current || lock.current) return;
          lastRead = Date.now();
          if (x.version > order.version ||
            (x.version === order.version && x.listReplaced && !order.listReplaced)) {
            accept(x);
            if (x.version > order.version) edit(false);
            show("");
          } else {
            pause(false);
            fail("");
          }
        }
        cursor = page.nextCursor ?? undefined;
      } catch (e: any) {
        if (!live || n !== seq.current || lock.current) return;
        if (e.status === 401 || e.status === 403) {
          cursor = undefined;
          lastRead = 0;
          pause(true);
          save("");
          setSiblings(null);
          show("");
          fail(
            "Your family session ended. Reopen this page and use the order reference and restore secret.",
          );
          return;
        }
        cursor = undefined;
        lastRead = 0;
        pause(true);
        show("");
        fail("Status unknown. Reconnect and check this order. " + explain(e));
      } finally {
        checking = false;
      }
    }
    const t = setInterval(checkOrder, 2000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [order]);
  function refreshBooklist() {
    edit(true);
    refresh((n) => n + 1);
    change("");
    variantSet("");
    setSecond("");
    setThird("");
    omit([]);
  }
  function act(op: Operation, body: unknown = {}) {
    run(async () => {
      try {
        accept(await call(op, { id: order.id, version: order.version, body }));
        notifyTabs({ changed: order.id });
      } catch (e: any) {
        if (e.code === "RECIPE_REPLACED") {
          accept(await call("track", { id: order.id }));
          if (order.state !== "APPROVED") refreshBooklist();
          throw Error("The school has published a new booklist. Check the updated order below.");
        }
        throw e;
      }
    });
  }
  const { variants, seconds, thirds, recipe, ambiguous } = resolveList(
    recipes,
    grade,
    variant,
    second,
    third,
  );
  const selection = selectionTotals(recipe?.items ?? [], exclude);
  const needsRefresh = !!order?.listReplaced &&
    ["DRAFT", "SUBMITTED", "IN_REVIEW", "REVISION_REQUIRED"].includes(order.state);
  const draft = !order || order.state === "DRAFT" || (needsRefresh && editing);
  const hasQuote = !!order?.quoteId && !!order?.items?.length;
  const reviewing = !!order && draft && hasQuote && !editing;
  const validQuote =
    reviewing &&
    !needsRefresh &&
    currentQuote(
      order,
      event,
      recipes.find((r) => r.recipeId === order.recipeId),
      order.exclude ?? [],
    );
  const openRecovery = () => {
    if (!recovery.current) return;
    listFamily();
    recovery.current.open = true;
    recovery.current.scrollIntoView({ block: "center" });
    recovery.current.querySelector("input")?.focus();
  };
  useEffect(() => {
    if (reviewing) quotePanel.current?.focus();
  }, [reviewing, order?.quoteId]);
  const picker = (
    label: string,
    options: string[],
    value: string,
    set: (s: string) => void,
  ) =>
    options.some(Boolean) && (
      <label>
        {label}
        <select
          value={value}
          onChange={(e) => {
            set(e.target.value);
            omit([]);
          }}
        >
          <option value="">Choose…</option>
          {[...new Set(options.filter(Boolean))].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
    );
  const school = events.find((e) => e.id === event)?.name;
  const familyPanel = (
    <div className="familyOrders stack no-print">
      {siblings === null ? (
        <button type="button" className="light" onClick={listFamily}>
          {order ? "Switch or add order" : "Show orders on this device"}
        </button>
      ) : (
        <>
          <h3>Orders on this device</h3>
          {!siblings.length ? (
            <p>
              No orders found in this session. Use your order reference and
              private restore secret below.
            </p>
          ) : (
            <p>
              Open orders and the last 20 finished orders in this family
              session. Each order has its own restore secret and pickup code.
            </p>
          )}
          {secret && (
            <label className="savedCheck">
              <input
                type="checkbox"
                checked={saved}
                onChange={(e) => setSaved(e.target.checked)}
              />
              I saved this order’s reference and private restore secret before
              leaving.
            </label>
          )}
          {siblings.map((row) => (
            <div key={row.id} className="familyRow">
              <div>
                <b>
                  {row.school}
                  {row.classLabel ? " · Class " + row.classLabel : ""}
                </b>
                <small>
                  {[
                    row.language2,
                    row.language3,
                    row.state.replaceAll("_", " "),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
                <small>
                  {stamp(row.createdAt)} · Ref {row.id.slice(-8)}
                </small>
              </div>
              {row.id === order?.id ? (
                <strong>Current</strong>
              ) : (
                <button
                  type="button"
                  className="light"
                  disabled={!!secret && !saved}
                  aria-label={"Open order " + row.id.slice(-8)}
                  onClick={() => switchOrder(row.id)}
                >
                  Open
                </button>
              )}
            </div>
          ))}
          <div className="actions">
            {order && (
              <button
                type="button"
                disabled={!!secret && !saved}
                onClick={leave}
              >
                Start another order
              </button>
            )}
            {!order && siblings.length > 0 && (
              <button
                type="button"
                className="light"
                onClick={() => clear(true)}
              >
                Clear family session
              </button>
            )}
            <button type="button" className="light" onClick={listFamily}>
              Refresh orders
            </button>
            <button
              type="button"
              className="light"
              onClick={() => setSiblings(null)}
            >
              Hide orders
            </button>
          </div>
        </>
      )}
    </div>
  );
  return (
    <div className="family">
      <Header label="School collection">
        <a href="#collection-guide">Collection guide</a>
        {!order && (
          <button
            type="button"
            className="recoverLink"
            onClick={openRecovery}
            disabled={!ready}
          >
            Find my order
          </button>
        )}
      </Header>
      <main>
        {!order && !event && (
          <div className="welcome">
            <div>
              <span>For students and families</span>
              <h1>
                Your school books,
                <br />
                <em>all in one place.</em>
              </h1>
              <p>
                Find your class list, choose the books you need and collect your
                set at school.
              </p>
            </div>
            <Books />
          </div>
        )}
        {(order || event) && (
          <h1 className="schoolTitle">{school || "Your school order"}</h1>
        )}
        <Steps state={order?.state} />
        {uncertain && (
          <button className="light no-print" onClick={() => location.reload()}>
            Reopen order
          </button>
        )}
        <fieldset disabled={busy || !ready || uncertain}>
          {alert}
          {restoring && (
            <p className="note">
              This browser cannot remember orders. Save your reference and
              private restore secret before leaving.
            </p>
          )}
          {error && (
            <p role="alert" className="error">
              {error}{" "}
              {!order && (
                <button className="light" onClick={() => location.reload()}>
                  Retry
                </button>
              )}
            </p>
          )}
          {!ready
            ? "Loading…"
            : !order && (
                <div className="box stack find">
                  <h2>Find your booklist</h2>
                  <label>
                    School
                    <select
                      value={event}
                      onChange={(e) => {
                        change("");
                        choose(e.target.value);
                        fail("");
                      }}
                    >
                      <option value="">Select a school</option>
                      {[...events]
                        .sort((a, b) => a.name.localeCompare(b.name, "en-IN"))
                        .map((e) => (
                          <option value={e.id} key={e.id}>
                            {e.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  {!fetchFailed && !events.length && (
                    <p>
                      There are no open school collections. You can still
                      recover an existing order below.
                    </p>
                  )}
                  <details ref={recovery}>
                    <summary>Recover an existing order</summary>
                    {familyPanel}
                    <p>
                      This order will join any family orders on this device. Use
                      a private device. Recovery cancels the previous secret and
                      pickup code.
                    </p>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const body = Object.fromEntries(
                          new FormData(e.currentTarget),
                        );
                        run(async () => {
                          const request = {
                            body: {
                              id: String(body.id).trim(),
                              secret: String(body.secret).trim(),
                            },
                          };
                          let recovered;
                          try {
                            recovered = await call("restoreToFamily", request);
                          } catch (err: any) {
                            if (err.status !== 401) throw err;
                            recovered = await call("recover", request);
                          }
                          setSiblings(null);
                          clear(false);
                          accept(recovered);
                          notifyTabs({ replaced: recovered.id });
                        });
                      }}
                    >
                      <label>
                        Order reference
                        <input required name="id" />
                      </label>
                      <label>
                        Private restore secret
                        <input
                          required
                          autoComplete="off"
                          type="password"
                          name="secret"
                        />
                      </label>
                      <button>Recover order</button>
                    </form>
                  </details>
                </div>
              )}
          {order && (
            <div className="box stack">
              <span className="tag">Order reference</span>
              <strong>{order.id}</strong>
              <details ref={privatePanel} className="private no-print">
                <summary>
                  {secret
                    ? "Save your private restore secret"
                    : "Need a new restore secret?"}
                </summary>
                {secret ? (
                  <>
                    <p>
                      Keep this separate from your pickup code. It disappears
                      when you leave this page.
                    </p>
                    <b>{secret}</b>
                  </>
                ) : (
                  <>
                    <p>
                      If you lost your saved secret, replace it here. This
                      cancels the old secret and any existing pickup code. Save
                      the new secret immediately.
                    </p>
                    <button type="button" onClick={replaceSecret}>
                      Replace restore secret
                    </button>
                  </>
                )}
              </details>
              <span className="status">{order.state}</span>
              {needsRefresh ? (
                <div className="note stack" role="status">
                  <strong>Your school has changed the booklist.</strong>
                  Choose your class again and check the new items. Your order
                  reference stays the same. You will need to accept a new quote.
                  {!editing && (
                    <button onClick={refreshBooklist}>Choose updated booklist</button>
                  )}
                </div>
              ) : (
                <p>{next[order.state]}</p>
              )}
              {order.listReplaced && order.state === "APPROVED" && (
                <p className="note">
                  A newer list is available. Your reservation covers the items below
                  until the deadline. Check the edition with the school before paying.
                </p>
              )}
              {order.expiresAt && !needsRefresh && (
                <small>Deadline {stamp(order.expiresAt)}</small>
              )}
              {familyPanel}
            </div>
          )}
          {draft && event && (!reviewing || catalogue !== "ready") && (
            <div className="box stack">
              {catalogue === "loading" && (
                <p role="status">Loading the school booklists…</p>
              )}
              {catalogue === "failed" && (
                <>
                  <p role="alert">We couldn’t load this school’s booklists.</p>
                  <button onClick={() => refresh((n) => n + 1)}>
                    Retry booklists
                  </button>
                </>
              )}
              {catalogue === "ready" && !recipes.length && (
                <p>
                  No booklists have been published for this school yet. Check
                  with the school desk.
                </p>
              )}
              {ambiguous && (
                <p role="alert">
                  More than one list matches this selection. Confirm your
                  booklist with the school before ordering.
                </p>
              )}
              {picker("Class", classChoices(recipes), grade, (s) => {
                change(s);
                variantSet("");
                setSecond("");
                setThird("");
              })}
              {variants.length > 1 &&
                picker("Booklist", variants, variant, (s) => {
                  variantSet(s);
                  setSecond("");
                  setThird("");
                })}
              {seconds.length === 1 ? (
                <p>Second language · {seconds[0]}</p>
              ) : (
                picker("Second language", seconds, second, (s) => {
                  setSecond(s);
                  setThird("");
                })
              )}
              {thirds.length === 1 ? (
                <p>Third language · {thirds[0]}</p>
              ) : (
                picker("Third language", thirds, third, setThird)
              )}
              {recipe && (
                <>
                  <h2>School set</h2>
                  {recipe.recipeVersion && (
                    <p>
                      {label(recipe)} · v{recipe.recipeVersion}
                    </p>
                  )}
                  {[
                    ...new Set<string>(
                      recipe.items.map((i: any) => i.category),
                    ),
                  ].map((c) => (
                    <div key={c}>
                      <h3>{c}</h3>
                      <Lines
                        items={recipe.items.filter(
                          (i: any) =>
                            i.category === c && !exclude.includes(i.skuId),
                        )}
                      />
                    </div>
                  ))}
                  <details>
                    <summary>Review items / Request changes</summary>
                    <p>
                      Optional items are included in the estimate. Remove any
                      titles you already have. Check the edition and quantity first.
                    </p>
                    {recipe.items.map((i: any) => (
                      <div className="line row" key={i.skuId}>
                        <span>
                          {i.quantity} × {i.title}
                          {i.edition && " · " + i.edition}
                          {i.optional && " · Optional"}
                          {" · "}{money(i.pricePaise * i.quantity)}
                        </span>
                        <button
                          className="light"
                          aria-label={(exclude.includes(i.skuId) ? "Undo removal of " : "Remove ") + i.title}
                          onClick={() =>
                            omit(
                              exclude.includes(i.skuId)
                                ? exclude.filter((s) => s !== i.skuId)
                                : [...exclude, i.skuId],
                            )
                          }
                        >
                          {exclude.includes(i.skuId) ? "Undo" : "Remove"}
                        </button>
                      </div>
                    ))}
                  </details>
                  <div aria-live="polite">
                    <p>
                      {selection.copies} {selection.copies === 1 ? "copy" : "copies"} selected
                      {selection.optionalCopies > 0 && " · " + selection.optionalCopies + " optional"}
                    </p>
                    {selection.skipped > 0 && (
                      <p className="note">
                        Removed · {removedTitles(exclude, recipe)} · {money(selection.skippedPaise)} less
                      </p>
                    )}
                    {!selection.copies && <p>Include at least one item to continue.</p>}
                    <div className="total row">Estimate <b>{money(selection.total)}</b></div>
                  </div>
                  <button
                    disabled={exclude.length === recipe.items.length}
                    onClick={() =>
                      run(async () => {
                        let x = order;
                        if (!x) {
                          if (cachedDraft.current?.school !== event) {
                            cachedDraft.current = {
                              school: event,
                              key: crypto.randomUUID(),
                            };
                          }
                          const request = {
                            key: cachedDraft.current.key,
                            body: { eventId: event },
                          };
                          try {
                            x = await call("draft", request);
                          } catch (e: any) {
                            if (e.status !== 401) throw e;
                            await call("guestSession");
                            x = await call("draft", request);
                          }
                          cachedDraft.current = null;
                          setSiblings(null);
                          clear(false);
                          accept(x);
                        }
                        const quote = await call("estimate", {
                          id: x.id, version: x.version,
                          body: { recipeId: recipe.recipeId, exclude },
                        }).catch((e: any) => {
                          if (e.code !== "RECIPE_REPLACED") throw e;
                          refreshBooklist();
                          throw Error("The school just updated this list. Choose your class again.");
                        });
                        accept(quote);
                        notifyTabs({ changed: quote.id });
                        edit(false);
                      })
                    }
                  >
                    Review quote
                  </button>
                </>
              )}
            </div>
          )}
          {order?.items && (!draft || reviewing) && (
            <div className="box stack" ref={quotePanel} tabIndex={-1}>
              <h2>
                {order.classLabel} ·{" "}
                {[order.language2, order.language3].filter(Boolean).join(" / ")}
              </h2>
              {order.recipeVersion && (
                <p>
                  {label(order)} · v{order.recipeVersion}
                </p>
              )}
              {needsRefresh && <p>Previous quote · for reference only</p>}
              <Lines items={order.items} />
              {order.exclude?.length > 0 && (
                <p className="note">
                  Removed ·{" "}
                  {removedTitles(
                    order.exclude,
                    order.omittedItems?.length === order.exclude.length
                      ? { ...order, items: order.omittedItems }
                      : recipes.find((r) => r.recipeId === order.recipeId),
                  )}
                </p>
              )}
              <div className="total row">
                Order total <b>{money(order.totalPaise)}</b>
              </div>
              {!needsRefresh && order.state === "REVISION_REQUIRED" && order.previous && (
                <section className="stack">
                  <h3>What changed</h3>
                  <p>{order.changeReason}</p>
                  {order.previous.items.map((i: any) => {
                    const n = order.items.find((x: any) => x.skuId === i.skuId);
                    if (n?.pricePaise === i.pricePaise) return null;
                    return (
                      <p key={i.skuId}>
                        {i.title} · {money(i.pricePaise)} →{" "}
                        {n ? money(n.pricePaise) : "Removed"}
                      </p>
                    );
                  })}
                  <p>
                    Previous total {money(order.previous.totalPaise)} · Change{" "}
                    {money(order.totalPaise - order.previous.totalPaise)}
                  </p>
                  <button
                    onClick={() => act("submit", { quoteId: order.quoteId })}
                  >
                    Accept revised quote
                  </button>
                </section>
              )}
              {!order.listReplaced && order.state === "APPROVED" && order.items.length > 1 && (
                <details>
                  <summary>Change approved items</summary>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const remove = new FormData(e.currentTarget).getAll(
                        "remove",
                      );
                      if (
                        remove.length &&
                        confirm(
                          "Release this reservation and request a new quote?",
                        )
                      )
                        act("amend", { remove });
                    }}
                  >
                    <p>
                      Tick items to remove. Changing the order releases the
                      whole hold and requires a new approval.
                    </p>
                    {order.items.map((i: any) => (
                      <label key={i.skuId}>
                        <input type="checkbox" name="remove" value={i.skuId} />
                        Remove {i.title}
                      </label>
                    ))}
                    <button>Release hold and revise</button>
                  </form>
                </details>
              )}
              {order.receiptId && (
                <p>
                  Cash receipt · {order.receiptId} · Change{" "}
                  {money(order.changePaise)}
                </p>
              )}
              {order.invoiceNumber && (
                <p>
                  Invoice {order.invoiceNumber} · {stamp(order.lastReleaseAt)}
                </p>
              )}
              {order.receiptId && (
                <button
                  className="light no-print"
                  onClick={() => window.print()}
                >
                  Print collection summary
                </button>
              )}
              {reviewing && !needsRefresh && (
                <>
                  {catalogue === "ready" && !validQuote && (
                    <p role="alert">
                      The published list has changed. Choose the current list
                      and review a fresh quote.
                    </p>
                  )}
                  <button
                    disabled={!validQuote || catalogue !== "ready"}
                    onClick={() => act("submit", { quoteId: order.quoteId })}
                  >
                    Accept this quote and submit
                  </button>
                  <button
                    className="light"
                    onClick={() => {
                      const original = recipes.find(
                        (r) => r.recipeId === order.recipeId,
                      );
                      if (original) {
                        change(original.classLabel);
                        variantSet(label(original));
                        setSecond(original.language2 || "None");
                        setThird(original.language3 || "None");
                        omit(order.exclude ?? []);
                      } else {
                        change("");
                        omit([]);
                      }
                      edit(true);
                    }}
                  >
                    Edit booklist
                  </button>
                </>
              )}
              {order.state === "APPROVED" &&
                (order.cashDue ? (
                  <p className="note">Cash still due</p>
                ) : (
                  <button onClick={() => act("tender")}>
                    Pay cash at pickup
                  </button>
                ))}
              {["FUNDED", "PART_RELEASED"].includes(order.state) && (
                <>
                  <p>{order.packed ? "Packed" : "Waiting for packing"}</p>
                  <h3>Still to collect</h3>
                  <Lines items={order.items.filter((i: any) => !i.released)} />
                  {proof && (
                    <div className="bill no-print">Pickup code · {proof}</div>
                  )}
                  <button onClick={() => act("proof")}>
                    {proof ? "Replace" : "Generate"} pickup code
                  </button>
                </>
              )}
            </div>
          )}
          {order && (
            <div className="actions">
              {[
                "DRAFT",
                "SUBMITTED",
                "IN_REVIEW",
                "APPROVED",
                "REVISION_REQUIRED",
              ].includes(order.state) && (
                <button
                  className="warn"
                  onClick={() => {
                    withdraw(true);
                    clear(false);
                  }}
                >
                  Withdraw
                </button>
              )}
              <button
                className="light"
                onClick={() => {
                  clear(true);
                  withdraw(false);
                }}
              >
                Clear family session
              </button>
            </div>
          )}
          {withdrawal &&
            [
              "DRAFT",
              "SUBMITTED",
              "IN_REVIEW",
              "APPROVED",
              "REVISION_REQUIRED",
            ].includes(order?.state) && (
              <form
                className="box"
                onSubmit={(e) => {
                  e.preventDefault();
                  const reason = String(
                    new FormData(e.currentTarget).get("reason"),
                  ).trim();
                  if (reason.length >= 3) act("withdraw", { reason });
                }}
              >
                <label>
                  Reason for withdrawing
                  <input
                    name="reason"
                    required
                    minLength={3}
                    maxLength={300}
                    pattern=".*\S.*\S.*\S.*"
                  />
                </label>
                <p>This cancels the order and releases any reserved copies.</p>
                <div className="actions">
                  <button className="warn">Confirm withdrawal</button>
                  <button
                    type="button"
                    className="light"
                    onClick={() => withdraw(false)}
                  >
                    Keep order
                  </button>
                </div>
              </form>
            )}
          {clearing && (
            <div className="box stack">
              <p>
                Save your order references and private restore secrets first.
                Clearing this device signs out all family orders in this
                browser.
              </p>
              <div className="actions">
                <button
                  onClick={() =>
                    run(async () => {
                      try {
                        await call("guestLogout");
                      } catch (e: any) {
                        if (e.status !== 401) throw e;
                      }
                      notifyTabs("signed-out");
                      leave();
                    })
                  }
                >
                  Clear this device
                </button>
                <button className="light" onClick={() => clear(false)}>
                  Go back
                </button>
              </div>
            </div>
          )}
        </fieldset>
        <Guide />
        <footer>
          Navin Bharati Book House <span>nbbh.shop</span>
        </footer>
      </main>
    </div>
  );
}
