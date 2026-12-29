import { savedOrderId, slipFields } from "../PrivateSlip";
import { SchoolNotice } from "../../../packages/ui/shared";
import { useText, usePrintQuery } from "../Language";
import React, { useState, useEffect, useRef } from "react";
import {
  Lines,
  useTask,
  stamp,
  money,
  explain,
} from "../../../packages/ui/shared";
import { call } from "../requests";
import type { Operation } from "../../../packages/api-client";
import { Guide, Steps } from "../Family";
import { Bookshop, ShopHeader, type School } from "../Bookshop";
import { Basket, CopyValue, Deadline } from "../Basket";
import {
  resolveList,
  currentQuote,
  classChoices,
  removedTitles,
  initialExclusions,
  readSelection,
  savedSelection,
  listLabel as label,
  type Booklist,
} from "../selection";
const ref = "nbbh:order";
const basketKey = "nbbh:selection";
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
  REFUNDED: "Cash returned for uncollected items. No further pickup is due.",
  CLOSED: "All items collected. Check your invoice before leaving.",
  CANCELLED: "Order cancelled.",
  EXPIRED: "Hold expired. Contact the school desk.",
};
export default function Guest() {
  const t = useText();
  const printQuery=usePrintQuery();
  const [events, list] = useState<School[]>([]),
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
    [removed, omit] = useState<string[] | null>(null),
    [proof, show] = useState(""),
    [secret, save] = useState(""),
    [error, fail] = useState(""),
    [expiredRef, rememberExpired] = useState(""),
    [uncertain, pause] = useState(false),
    [ready, start] = useState(false);
  const { run, alert, busy, lock } = useTask(t);
  const seq = useRef(0);
  const requested = useRef<string | null>(null);
  const [notice, inform] = useState("");

  const quotePanel = useRef<HTMLDivElement>(null);
  const recovery = useRef<HTMLDetailsElement>(null);
  const cachedDraft = useRef<{ school: string; key: string } | null>(null);
  const privatePanel = useRef<HTMLDetailsElement>(null);
  const familyChannel = useRef<BroadcastChannel | null>(null);
  const leave = (signedOut = false) => {
    try {
      sessionStorage.removeItem(ref);
      if (signedOut) sessionStorage.removeItem("nbbh:familyOrders");
      sessionStorage.removeItem(basketKey);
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
      if (data === "signed-out") leave(true);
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
          rememberExpired(order.id);
          setOrder(undefined);
          save("");
          show("");
          pause(true);
          throw Error("Your family session ended. Reopen this page and use the order reference and restore secret.");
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
      sessionStorage.removeItem(basketKey);
    } catch {
      restore(true);
    }
    requested.current = null;
    inform("");
    choose(x.eventId);
    if (record.accessHold) {
      save("");
      show("");
    } else if (privateValue) {
      setSaved(false);
      save(privateValue);
    }
    show(record.accessHold ? "" : pickup ?? "");
    fail("");
  }
  useEffect(() => {
    let live = true;
    async function init() {
      let id: string | null = null;
      try {
        id = savedOrderId(sessionStorage.getItem(ref));
      } catch {
        if (live) restore(true);
      }
      const directory = call("events").then(
        (data) => data.items as School[],
        () => null,
      );
      // A directory outage must not strand a family with an existing order.
      if (id) {
        try {
          const record = await call("track", { id });
          if (!live) return;
          accept(record);
          start(true);
          const schools = await directory;
          if (live && schools) list(schools);
          return;
        } catch {
          if (!live) return;
          fail(
            "We could not reopen this order. Retry or recover it with your private restore secret.",
          );
          // Keep a saved order visible even if browsing is temporarily unavailable.
          start(true);
          return;
        }
      }
      const schools = await directory;
      if (!live) return;
      if (schools) {
        list(schools);
        const params = new URLSearchParams(location.search);
        const target = params.get("event");
        if (target && schools.some((e) => e.id === target)) {
          requested.current = params.get("list");
          choose(target);
        } else if (target) {
          inform(
            "This school is no longer accepting orders. Choose an open booklist or find an existing order.",
          );
        }
      } else {
        markFailed(true);
        fail("The school list could not be loaded. Please retry.");
      }
      start(true);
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
    omit(null);
    load([]);
    catalogueState(event ? "loading" : "idle");
    if (!event) return;
    let live = true;
    call("catalogue", { id: event })
      .then((x) => {
        if (live) {
          load(x.items);
          const target = requested.current;
          if (target) {
            const list = (x.items as Booklist[]).find(
              (r) => r.recipeId === target,
            );
            requested.current = null;
            if (list) {
              change(list.classLabel);
              variantSet(label(list));
              setSecond(list.language2 || "None");
              setThird(list.language3 || "None");
              try {
                omit(readSelection(sessionStorage.getItem(basketKey), list));
              } catch {
                omit(null);
              }
            } else
              inform(
                "This booklist has changed. Please choose the current list for your class.",
              );
          }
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
    if (!order) return;
    // A finished order can still move to a different device or lose its session.
    const finished = ["CLOSED", "CANCELLED", "EXPIRED", "REFUNDED"].includes(order.state);
    let live = true,
      checking = false,
      cursor: string | undefined,
      lastRead = 0;
    async function checkOrder() {
      if (lock.current || checking || document.hidden) return;
      checking = true;
      const n = ++seq.current;
      try {
        const page = finished ? { resetRequired: true, items: [], nextCursor: undefined } : await call("guestUpdates", {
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
          if (
            x.version > order.version ||
            Boolean(x.paymentReview) !== Boolean(order.paymentReview) ||
            Boolean(x.accessHold) !== Boolean(order.accessHold) ||
            Boolean(x.listReplaced) !== Boolean(order.listReplaced)
          ) {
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
          rememberExpired(order.id);
          setOrder(undefined);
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
        fail("Status unknown. Reconnect and check this order.");
      } finally {
        checking = false;
      }
    }
    const resume = () => {
      lastRead = 0;
      void checkOrder();
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    const t = setInterval(checkOrder, finished ? 60000 : 2000);
    return () => {
      live = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
    };
  }, [order]);
  function refreshBooklist() {
    edit(true);
    refresh((n) => n + 1);
    change("");
    variantSet("");
    setSecond("");
    setThird("");
    omit(null);
  }
  async function reconcileChange(e: any, id: string) {
    if (
      e.status &&
      e.status < 500 &&
      ![401, 403, 408, 409, 412].includes(e.status)
    )
      throw e;
    show("");
    let latest;
    try {
      latest = await call("track", { id });
    } catch (readError: any) {
      if ([401, 403].includes(readError.status)) {
        rememberExpired(id);
        setOrder(undefined);
        save("");
        setSiblings(null);
      }
      pause(true);
      fail(
        "Status unknown. Reconnect and check this order before trying again.",
      );
      return;
    }
    accept(latest);
    edit(false);
    if (e.code === "RECIPE_REPLACED") {
      if (latest.state !== "APPROVED") refreshBooklist();
      throw Error(
        "The school has published a new booklist. Check the updated order below.",
      );
    }
    throw Error(
      "We refreshed your order after an interrupted or conflicting change. Check its status below before trying again.",
    );
  }
  function act(op: Operation, body: unknown = {}) {
    run(async () => {
      try {
        accept(await call(op, { id: order.id, version: order.version, body }));
        notifyTabs({ changed: order.id });
      } catch (e: any) {
        await reconcileChange(e, order.id);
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
  useEffect(() => {
    if (order || !event || catalogue !== "ready" || requested.current) return;
    const params = new URLSearchParams({ event });
    if (recipe) params.set("list", recipe.recipeId);
    history.replaceState(history.state, "", "/?" + params + location.hash);
  }, [order, event, catalogue, recipe]);
  const exclude = removed ?? initialExclusions(recipe);
  function updateBasket(ids: string[]) {
    omit(ids);
    if (!recipe || order) return;
    try {
      sessionStorage.setItem(basketKey, savedSelection(recipe, ids));
    } catch {
      restore(true);
    }
  }
  const needsRefresh =
    !!order?.listReplaced &&
    ["DRAFT", "SUBMITTED", "IN_REVIEW", "REVISION_REQUIRED"].includes(
      order.state,
    );
  const draft = !order || (!order.childGroups && (order.state === "DRAFT" || (needsRefresh && editing)));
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
    if (ready && !order && error && recovery.current)
      recovery.current.open = true;
  }, [ready, order, error]);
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
        {t(label)}
        <select
          value={value}
          onChange={(e) => {
            set(e.target.value);
            omit(null);
          }}
        >
          <option value="">{t("Choose…")}</option>
          {[...new Set(options.filter(Boolean))].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
    );
  const selectedSchool = events.find((e) => e.id === event);
  const school = selectedSchool?.name;
  const pickup = selectedSchool?.collection;
  const paused = order && order.state !== "REFUNDED" &&
    (order.dispute || order.accessHold || order.exception || order.paymentReview);
  const familyPanel = (
    <div className="familyOrders stack no-print">
      {siblings === null ? (
        <button type="button" className="light" onClick={listFamily}>
          {order ? t("Switch or add order") : t("Show orders on this device")}
        </button>
      ) : (
        <>
          <h3>{t("Orders on this device")}</h3>
          {!siblings.length ? (
            <p>
              {t(
                "No orders found in this session. Use your order reference and private restore secret below.",
              )}{" "}
            </p>
          ) : (
            <p>
              {t(
                "Open orders and the last 20 finished orders in this family session. Each order has its own restore secret and pickup code.",
              )}{" "}
            </p>
          )}
          {secret && (
            <label className="savedCheck">
              <input
                type="checkbox"
                checked={saved}
                onChange={(e) => setSaved(e.target.checked)}
              />
              {t(
                "I saved this order’s reference and private restore secret before leaving.",
              )}{" "}
            </label>
          )}
          {siblings.map((row) => (
            <div key={row.id} className="familyRow">
              <div>
                <b>
                  {row.school}
                  {row.classLabel ? " · " + t("Class") + " " + row.classLabel : ""}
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
                  {stamp(row.createdAt)} · {t("Ref")} {row.id.slice(-8)}
                </small>
              </div>
              {row.id === order?.id ? (
                <strong>{t("Current")}</strong>
              ) : (
                <button
                  type="button"
                  className="light"
                  disabled={!!secret && !saved}
                  aria-label={t("Open order") + " " + row.id.slice(-8)}
                  onClick={() => switchOrder(row.id)}
                >
                  {t("Open")}{" "}
                </button>
              )}
            </div>
          ))}
          <div className="actions">
            {order && (
              <button
                type="button"
                disabled={!!secret && !saved}
                onClick={() => leave()}
              >
                {t("Start another order")}{" "}
              </button>
            )}
            {!order && siblings.length > 0 && (
              <button
                type="button"
                className="light"
                onClick={() => clear(true)}
              >
                {t("Clear family session")}{" "}
              </button>
            )}
            <button type="button" className="light" onClick={listFamily}>
              {t("Refresh orders")}{" "}
            </button>
            <button
              type="button"
              className="light"
              onClick={() => setSiblings(null)}
            >
              {t("Hide orders")}{" "}
            </button>
          </div>
        </>
      )}
    </div>
  );
  if (expiredRef) return (
    <main id="main" className="box stack">
      <p role="alert">{t("Your family session ended. Reopen this page and use the order reference and restore secret.")}</p>
      <p>{t("Order reference")} · {expiredRef}</p>
      <button type="button" onClick={() => {
        try { sessionStorage.removeItem(ref); } catch { /* Storage disabled. */ }
        location.reload();
      }}>{t("Reopen order")}</button>
    </main>
  );
  return (
    <div className="family">
      <ShopHeader
        active={!!order}
        find={!order && ready ? openRecovery : undefined}
      />
      <main id="main" tabIndex={-1} className="wrap">
        <SchoolNotice translate={t}/>
        <a className="backlink no-print" href={event ? "/collection?event="+encodeURIComponent(event) : "/collection"}>{t("Combined child orders, receipts and refund help")}</a>
        {notice && (
          <p className="note" role="status">
            {t(notice)}
          </p>
        )}
        {!order && !event && ready && !fetchFailed && !error && (
          <Bookshop schools={events} />
        )}
        {event && !order && (
          <a className="backlink" href="/">
            {t("← Browse all booklists")}{" "}
          </a>
        )}
        {(order || event) && (
          <>
            <h1 className="schoolTitle">{school || t("Your school order")}</h1>
            <Steps state={order?.state} />
            {pickup && (
              <aside className="pickupDetails">
                <b>{t("Pickup details")}</b>
                <span>
                  {pickup.desk} · {pickup.hours} IST
                </span>
                <a href={"tel:" + pickup.phone.replace(/[^0-9+]/g, "")}>
                  {t("Help desk")} · {pickup.phone}
                </a>
              </aside>
            )}
          </>
        )}
        {uncertain && (
          <button className="light no-print" onClick={() => location.reload()}>
            {t("Reopen order")}{" "}
          </button>
        )}
        <fieldset
          className={order ? "order-flow" : "shopping"}
          disabled={busy || !ready || uncertain}
        >
          {alert}
          {restoring && (
            <p className="note">
              {t("This browser cannot remember orders. Save your reference and private restore secret before leaving.")}
            </p>
          )}
          {error && (
            <p role="alert" className="error">
              {t(error)}{" "}
              {!order && (
                <>
                  <button className="light" onClick={() => location.reload()}>
                    {t("Retry")}{" "}
                  </button>
                  {!fetchFailed && (
                    <button className="text-button" onClick={() => leave()}>
                      {t("Browse booklists instead")}{" "}
                    </button>
                  )}
                </>
              )}
            </p>
          )}
          {!ready
            ? "Loading…"
            : !order && (
                <div className={"find" + (event ? " selected-school" : "")}>
                  {event && (
                    <label>
                      {t("School")}{" "}
                      <select
                        value={event}
                        onChange={(e) => {
                          requested.current = null;
                          inform("");
                          change("");
                          choose(e.target.value);
                          fail("");
                          history.replaceState(
                            history.state,
                            "",
                            "/?" +
                              new URLSearchParams({ event: e.target.value }),
                          );
                        }}
                      >
                        {events.map((e) => (
                          <option value={e.id} key={e.id}>
                            {e.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <details ref={recovery} className="recovery box">
                    <summary>{t("Recover an existing order")}</summary>
                    {familyPanel}
                    <p>
                      {t(
                        "This order will join any family orders on this device. Use a private device. Recovery cancels the previous secret and pickup code.",
                      )}{" "}
                    </p>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const request = { body: slipFields(new FormData(e.currentTarget)) };
                        run(async () => {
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
                        {t("Order reference")} <input required name="id" />
                      </label>
                      <label>
                        {t("Private restore secret")}{" "}
                        <input
                          required
                          autoComplete="off"
                          type="password"
                          name="secret"
                        />
                      </label>
                      <button>{t("Recover order")}</button>
                    </form>
                  </details>
                </div>
              )}
          {order && (
            <div className="box stack order-info" id="order-detail">
              <div className="row">
                <span className="tag">{t("Order reference")}</span>
                <CopyValue value={order.id} label={t("Copy reference")} />
              </div>
              <strong className="order-number">{order.id}</strong>
              {order.accessHold ? (
                <p role="alert">{t("Pickup paused for access verification. Please visit the service counter.")}</p>
              ) : <details ref={privatePanel} className="private no-print">
                <summary>
                  {secret
                    ? t("Save your private restore secret")
                    : t("Need a new restore secret?")}
                </summary>
                {secret ? (
                  <>
                    <p>
                      {t(
                        "Keep this separate from your pickup code. It disappears when you leave this page.",
                      )}{" "}
                    </p>
                    <b>{secret}</b>
                    <CopyValue value={secret} label={t("Copy secret")} />
                  </>
                ) : (
                  <>
                    <p>
                      {t("If you lost your saved secret, replace it here. This cancels the old secret and any existing pickup code. Save the new secret immediately.")}
                    </p>
                    <button type="button" onClick={replaceSecret}>
                      {t("Replace restore secret")}{" "}
                    </button>
                  </>
                )}
              </details>}
              <span className="status">{order.state}</span>
              {needsRefresh ? (
                <div className="note stack" role="status">
                  <strong>{t("Your school has changed the booklist.")}</strong>
                  {t("Choose your class again and check the new items. Your order reference stays the same. You will need to accept a new quote.")}
                  {!paused && !editing && !order.childGroups && (
                    <button onClick={refreshBooklist}>
                      {t("Choose updated booklist")}{" "}
                    </button>
                  )}
                </div>
              ) : (
                <p role="status">{paused ? (order.paymentReview
                  ? t("Payment under review. Do not pay again.")
                  : t("Pickup paused. Open collection details to check the case."))
                  : order.state==="CLOSED" && order.refundHistory?.length
                    ? t("Collection complete. Some copies were refunded.")
                    : t(next[order.state] ?? order.state)}</p>
              )}
              {order.childGroups && <p>{t("Use collection details to review each child’s set separately.")}</p>}
              {(order.childGroups || order.receiptId || paused) && (
                <a className="no-print" href="/collection">{t("Collection details, receipts and refunds")}</a>
              )}
              {order.listReplaced && order.state === "APPROVED" && (
                <p className="note">
                  {t("A newer list is available. Your reservation covers the items below until the deadline. Check the edition with the school before paying.")}
                </p>
              )}
              {order.expiresAt &&
                order.state === "APPROVED" &&
                !needsRefresh && (
                  <Deadline
                    expires={order.expiresAt}
                    serverTime={order.serverTime}
                  />
                )}
              {familyPanel}
            </div>
          )}
          {!paused && draft && event && (!reviewing || catalogue !== "ready") && (
            <div className="list-config stack">
              <div className="box choices">
                <h2>{t("Choose your booklist")}</h2>
                <div className="choices-grid">
                  {catalogue === "loading" && (
                    <p role="status">{t("Loading the school booklists…")}</p>
                  )}
                  {catalogue === "failed" && (
                    <>
                      <p role="alert">
                        {t("We couldn’t load this school’s booklists.")}{" "}
                      </p>
                      <button onClick={() => refresh((n) => n + 1)}>
                        {t("Retry booklists")}{" "}
                      </button>
                    </>
                  )}
                  {catalogue === "ready" && !recipes.length && (
                    <p>
                      {t("No booklists have been published for this school yet. Check with the school desk.")}
                    </p>
                  )}
                  {ambiguous && (
                    <p role="alert">
                      {t("More than one list matches this selection. Confirm your booklist with the school before ordering.")}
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
                    <p>
                      {t("Second language ·")} {seconds[0]}
                    </p>
                  ) : (
                    picker("Second language", seconds, second, (s) => {
                      setSecond(s);
                      setThird("");
                    })
                  )}
                  {thirds.length === 1 ? (
                    <p>
                      {t("Third language ·")} {thirds[0]}
                    </p>
                  ) : (
                    picker("Third language", thirds, third, setThird)
                  )}
                </div>
              </div>
              {recipe && (
                <Basket
                  key={recipe.recipeId}
                  school={school || t("School set")}
                  list={recipe}
                  exclude={exclude}
                  omit={updateBasket}
                  review={() =>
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
                        id: x.id,
                        version: x.version,
                        body: { recipeId: recipe.recipeId, exclude },
                      }).catch((e: any) => reconcileChange(e, x.id));
                      if (!quote) return;
                      accept(quote);
                      notifyTabs({ changed: quote.id });
                      edit(false);
                    })
                  }
                />
              )}
            </div>
          )}
          {order?.items && (!draft || reviewing) && (
            <div className="box stack" ref={quotePanel} tabIndex={-1}>
              <h2>
                {t("Class")} {order.classLabel} ·{" "}
                {[order.language2, order.language3].filter(Boolean).join(" / ")}
              </h2>
              {order.recipeVersion && (
                <p>
                  {label(order)} · v{order.recipeVersion}
                </p>
              )}
              {needsRefresh && (
                <p>{t("Previous quote · for reference only")}</p>
              )}
              <Lines items={order.items} />
              {reviewing && (
                <p>
                  {t(
                    "Nothing is due online. Approval reserves these books for 15 minutes. Pay cash at the school desk during that time.",
                  )}{" "}
                </p>
              )}
              {order.exclude?.length > 0 && (
                <p className="note">
                  {t("Removed ·")}{" "}
                  {removedTitles(
                    order.exclude,
                    order.omittedItems?.length === order.exclude.length
                      ? { ...order, items: order.omittedItems }
                      : recipes.find((r) => r.recipeId === order.recipeId),
                  )}
                </p>
              )}
              <div className="total row">
                {t("Order total")} <b>{money(order.totalPaise)}</b>
              </div>
              {!paused && !order.childGroups && !needsRefresh &&
                order.state === "REVISION_REQUIRED" &&
                order.previous && (
                  <section className="stack">
                    <h3>{t("What changed")}</h3>
                    <p>{order.changeReason}</p>
                    {order.previous.items.map((i: any) => {
                      const n = order.items.find(
                        (x: any) => x.skuId === i.skuId,
                      );
                      if (n?.pricePaise === i.pricePaise && n?.quantity === i.quantity) return null;
                      return (
                        <p key={i.skuId}>
                          {i.title} · {i.quantity} × {money(i.pricePaise)} →{" "}
                          {n ? n.quantity+" × "+money(n.pricePaise) : t("Removed")}
                        </p>
                      );
                    })}
                    {order.items.filter((item: any) => !order.previous.items.some((old: any) => old.skuId === item.skuId))
                      .map((item: any) => (
                        <p key={item.skuId}>{t("Added")} · {item.title} · {item.quantity} × {money(item.pricePaise)}</p>
                      ))}
                    <p>
                      {t("Previous total")} {money(order.previous.totalPaise)} ·
                      {t("Difference")}{" "}
                      {money(order.totalPaise - order.previous.totalPaise)}
                    </p>
                    <button
                      onClick={() => act("submit", { quoteId: order.quoteId })}
                    >
                      {t("Accept revised quote")}{" "}
                    </button>
                  </section>
                )}
              {!paused && !order.childGroups && !order.listReplaced &&
                order.state === "APPROVED" &&
                order.items.length > 1 && (
                  <details>
                    <summary>{t("Change approved items")}</summary>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const remove = new FormData(e.currentTarget).getAll(
                          "remove",
                        );
                        if (
                          remove.length &&
                          confirm(
                            t("Release this reservation and request a new quote?"),
                          )
                        )
                          act("amend", { remove });
                      }}
                    >
                      <p>
                        {t("Tick items to remove. Changing the order releases the whole hold and requires a new approval.")}
                      </p>
                      {order.items.map((i: any) => (
                        <label key={i.skuId}>
                          <input
                            type="checkbox"
                            name="remove"
                            value={i.skuId}
                          />
                          {t("Remove")} {i.title}
                        </label>
                      ))}
                      <button>{t("Release hold and revise")}</button>
                    </form>
                  </details>
                )}
              {!order.accessHold && order.receiptId && (
                <p>
                  {t("Cash receipt ·")} {order.receiptId} · {t("Change")}{" "}
                  {money(order.changePaise)}
                  <br/><a className="no-print" target="_blank" rel="noopener noreferrer"
                    href={"/api/v1/guest/orders/"+encodeURIComponent(order.id)+"/receipt"+printQuery}>{t("Print original cash receipt (PDF)")}</a>
                  {(order.invoiceNumber||order.refundHistory?.length>0||order.state==="REFUNDED") && <>
                    <br/><a className="no-print" target="_blank" rel="noopener noreferrer"
                      href={"/api/v1/guest/orders/"+encodeURIComponent(order.id)+"/bill"+printQuery}>
                      {t(order.refundHistory?.length||order.state==="REFUNDED"?"Print cash refund (PDF)":"Print bill (PDF)")}
                    </a>
                  </>}
                </p>
              )}
              {!order.accessHold && order.invoiceNumber && (
                <p>
                  {t("Invoice")} {order.invoiceNumber} ·{" "}
                  {stamp(order.lastReleaseAt)}
                </p>
              )}
              {!order.accessHold && order.receiptId && (
                <button
                  className="light no-print"
                  onClick={() => window.print()}
                >
                  {t("Print collection summary")}{" "}
                </button>
              )}
              {!paused && reviewing && !needsRefresh && (
                <>
                  {catalogue === "ready" && !validQuote && (
                    <p role="alert">
                      {t("The published list has changed. Choose the current list and review a fresh quote.")}
                    </p>
                  )}
                  <button
                    disabled={!validQuote || catalogue !== "ready"}
                    onClick={() => act("submit", { quoteId: order.quoteId })}
                  >
                    {t("Accept this quote and submit")}{" "}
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
                        omit(null);
                      }
                      edit(true);
                    }}
                  >
                    {t("Edit booklist")}{" "}
                  </button>
                </>
              )}
              {!paused && order.state === "APPROVED" &&
                (order.cashDue ? (
                  <p className="note">{t("Cash still due")}</p>
                ) : (
                  <button onClick={() => act("tender")}>
                    {t("Pay cash at pickup")}{" "}
                  </button>
                ))}
              {!paused && ["FUNDED", "PART_RELEASED"].includes(order.state) && (
                <>
                  <p>{order.packed ? t("Packed") : t("Waiting for packing")}</p>
                  <h3>{t("Still to collect")}</h3>
                  <Lines items={order.items.filter((i: any) => !i.released)
                    .map((i: any) => ({ ...i, quantity: i.quantity - (i.issuedQuantity ?? 0) - (i.refundedQuantity ?? 0) }))
                    .filter((i: any) => i.quantity > 0)} />
                  {proof && (
                    <div className="bill no-print">
                      {t("Pickup code ·")} {proof}
                    </div>
                  )}
                  <button onClick={() => act("proof")}>
                    {t(proof ? "Replace pickup code" : "Generate pickup code")}{" "}
                  </button>
                </>
              )}
            </div>
          )}
          {order && (
            <div className="actions">
              {!paused && [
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
                  {t("Withdraw")}{" "}
                </button>
              )}
              <button
                className="light"
                onClick={() => {
                  clear(true);
                  withdraw(false);
                }}
              >
                {t("Clear family session")}{" "}
              </button>
            </div>
          )}
          {!paused && withdrawal &&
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
                  {t("Reason for withdrawing")}{" "}
                  <input
                    name="reason"
                    required
                    minLength={3}
                    maxLength={300}
                    pattern=".*\S.*\S.*\S.*"
                  />
                </label>
                <p>
                  {t(
                    "This cancels the order and releases any reserved copies.",
                  )}
                </p>
                <div className="actions">
                  <button className="warn">{t("Confirm withdrawal")}</button>
                  <button
                    type="button"
                    className="light"
                    onClick={() => withdraw(false)}
                  >
                    {t("Keep order")}{" "}
                  </button>
                </div>
              </form>
            )}
          {clearing && (
            <div className="box stack">
              <p>
                {t("Save your order references and private restore secrets first. Clearing this device signs out all family orders in this browser.")}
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
                      leave(true);
                    })
                  }
                >
                  {t("Clear this device")}{" "}
                </button>
                <button className="light" onClick={() => clear(false)}>
                  {t("Go back")}{" "}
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
