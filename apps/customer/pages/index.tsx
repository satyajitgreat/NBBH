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
const ref = "nbbh:order";
const next: Record<string, string> = {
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
    [recipes, load] = useState<any[]>([]),
    [variant,variantSet]=useState(""),
    [grade, change] = useState(""),
    [second, setSecond] = useState(""),
    [third, setThird] = useState(""),
    [exclude, omit] = useState<string[]>([]),
    [proof, show] = useState(""),
    [secret, save] = useState(""),
    [error, fail] = useState(""),
    [uncertain,pause]=useState(false),
    [ready, start] = useState(false);
  const { run, alert, busy, lock } = useTask();
  const seq = useRef(0);
  function accept(x: any) {
    pause(false);
    seq.current++;
    setOrder(x);
    sessionStorage.setItem(ref, x.id);
    choose(x.eventId);
    if (x.secret) save(x.secret);
    if (x.proof) show(x.proof);
    fail("");
  }
  useEffect(() => {
    let live = true;
    async function init() {
      const id = sessionStorage.getItem(ref);
      try {
        const all = await call("events");
        if (!live) return;
        list(all.items);
        const target = new URLSearchParams(location.search).get("event");
        if (target && all.items.some((e: any) => e.id === target))
          choose(target);
        if (id) {
          const x = await call("track", { id });
          if (live) accept(x);
        }
      } catch (e) {
        if (live) fail(explain(e));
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
    change("");variantSet("");
    setSecond("");
    setThird("");
    omit([]);
    load([]);
    if (!event) return;
    let live = true;
    call("catalogue", { id: event })
      .then((x) => {
        if (live) load(x.items);
      })
      .catch((e) => {
        if (live) fail(explain(e));
      });
    return () => {
      live = false;
    };
  }, [event]);
  useEffect(() => {
    if (!order || ["CLOSED", "CANCELLED", "EXPIRED"].includes(order.state))
      return;
    let live=true,checking=false,cursor:string|undefined,lastRead=0;
    async function checkOrder(){
      if(lock.current||checking)return;
      checking=true;
      const n=++seq.current;
      try{
        const page=await call("guestUpdates",{query:cursor?{cursor}:undefined});
        if(!live||n!==seq.current||lock.current)return;
        // Poll the detail periodically even if the delivery worker is delayed.
        if(page.resetRequired||Date.now()-lastRead>=6000||
            page.items.some((x:any)=>x.aggregateId===order.id&&Number(x.revision)>order.version)){
          const x=await call("track",{id:order.id});
          if(!live||n!==seq.current||lock.current)return;
          lastRead=Date.now();
          if(x.version>order.version){accept(x);show("")}
          else {pause(false);fail("")}
        }
        cursor=page.nextCursor??undefined;
      }catch(e){
        if(!live||n!==seq.current||lock.current)return;
        cursor=undefined;lastRead=0;pause(true);show("");
        fail("Status unknown. Reconnect and check this order. "+explain(e));
      }finally{checking=false}
    }
    const t=setInterval(checkOrder,2000);
    return ()=>{live=false;clearInterval(t)};
  }, [order]);
  function act(op: Operation, body: unknown = {}) {
    run(async () =>
      {
        try{accept(await call(op,{id:order.id,version:order.version,body}))}
        catch(e:any){
          if(e.code==="RECIPE_REPLACED"){
            load((await call("catalogue",{id:event})).items);
            change("");variantSet("");setSecond("");setThird("");omit([]);
            throw Error("The school published a new booklist. Select your class and review a new quote.");
          }
          throw e;
        }
      },
    );
  }
  const classes=recipes.filter(r=>r.classLabel===grade);
  const label=(r:any)=>[r.academicYear,r.section&&"Section "+r.section,r.kind??"COMBINED"].filter(Boolean).join(" · ");
  const variants=[...new Set<string>(classes.map(label))];
  const byClass=variants.length<=1?classes:classes.filter(r=>label(r)===variant);
  const choices=(rows:any[],key:string)=>rows.some(r=>r[key])?[...new Set<string>(rows.map(r=>r[key]||"None"))]:[];
  const seconds=choices(byClass,"language2");
  const bySecond=byClass.filter(r=>!seconds.length||(r.language2||"None")===(seconds.length===1?seconds[0]:second));
  const thirds=choices(bySecond,"language3");
  const recipe=bySecond.find(r=>!thirds.length||(r.language3||"None")===(thirds.length===1?thirds[0]:third));
  const draft = !order || order.state === "DRAFT";
  const sum = (items: any[]) =>
    items.reduce((a, b) => a + b.quantity * b.pricePaise, 0);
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
  return (
    <>
      <Header label="School collection" />
      <main style={{ maxWidth: 720 }}>
        <fieldset disabled={busy || !ready || uncertain}>
          <h1>{school || "Order your school set"}</h1>
          {alert}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          {!ready
            ? "Loading…"
            : !order && (
                <div className="box stack">
                  <label>
                    School
                    <select
                      value={event}
                      onChange={(e) => choose(e.target.value)}
                    >
                      <option value="">Select a school</option>
                      {events.map((e) => (
                        <option value={e.id} key={e.id}>
                          {e.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {!events.length && <p>No active events</p>}
                  <details>
                    <summary>Recover an existing order</summary>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const body = Object.fromEntries(
                          new FormData(e.currentTarget),
                        );
                        run(async () =>
                          accept(await call("recover", { body })),
                        );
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
              {secret && (
                <details>
                  <summary>Save your private restore secret</summary>
                  <p>
                    Keep this separate from your pickup code. It disappears when
                    you leave this page.
                  </p>
                  <b>{secret}</b>
                </details>
              )}
              <span className="status">{order.state}</span>
              <p>{next[order.state]}</p>
              {order.expiresAt && (
                <small>Deadline {stamp(order.expiresAt)}</small>
              )}
            </div>
          )}
          {draft && event && (
            <div className="box stack">
              {picker(
                "Class",
                recipes.map((r) => r.classLabel),
                grade,
                (s) => {
                  change(s);variantSet("");
                  setSecond("");
                  setThird("");
                },
              )}
              {variants.length>1&&picker("Booklist",variants,variant,s=>{variantSet(s);setSecond("");setThird("")})}
              {seconds.length===1?<p>Second language · {seconds[0]}</p>:picker(
                "Second language",
                seconds,
                second,
                (s) => {
                  setSecond(s);
                  setThird("");
                },
              )}
              {thirds.length===1?<p>Third language · {thirds[0]}</p>:picker(
                "Third language",
                thirds,
                third,
                setThird,
              )}
              {recipe && (
                <>
                  <h2>School set</h2>
                  {recipe.recipeVersion&&<p>{label(recipe)} · v{recipe.recipeVersion}</p>}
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
                    {recipe.items.map((i: any) => (
                      <div className="line row" key={i.skuId}>
                        {i.title}
                        <button
                          className="light"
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
                  <div className="total row">
                    Estimate{" "}
                    <b>
                      {money(
                        sum(
                          recipe.items.filter(
                            (i: any) => !exclude.includes(i.skuId),
                          ),
                        ),
                      )}
                    </b>
                  </div>
                  <button
                    disabled={exclude.length === recipe.items.length}
                    onClick={() =>
                      run(async () => {
                        let x = order;
                        if (!x) {
                          await call("guestSession");
                          x = await call("draft", { body: { eventId: event } });
                          accept(x);
                        }
                        accept(
                          await call("estimate", {
                            id: x.id,
                            version: x.version,
                            body: { recipeId: recipe.recipeId, exclude },
                          }),
                        );
                      })
                    }
                  >
                    Review quote
                  </button>
                </>
              )}
            </div>
          )}
          {order?.items && (
            <div className="box stack">
              <h2>
                {order.classLabel} ·{" "}
                {[order.language2, order.language3].filter(Boolean).join(" / ")}
              </h2>
              {order.recipeVersion&&<p>{label(order)} · v{order.recipeVersion}</p>}
              <Lines items={order.items} />
              {order.exclude?.length > 0 && (
                <p className="note">Removed · {order.exclude.join(", ")}</p>
              )}
              <div className="total row">
                Order total <b>{money(order.totalPaise)}</b>
              </div>
              {order.state === "REVISION_REQUIRED" && order.previous && (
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
              {order.state === "APPROVED" && order.items.length > 1 && (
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
              {draft && (
                <button
                  onClick={() => act("submit", { quoteId: order.quoteId })}
                >
                  Accept this quote and submit
                </button>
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
                  {proof && <div className="bill">Pickup code · {proof}</div>}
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
                    const reason = prompt("Why are you withdrawing?");
                    if (reason) act("withdraw", { reason });
                  }}
                >
                  Withdraw
                </button>
              )}
              <button
                className="light"
                onClick={() => {
                  if (
                    confirm(
                      "Save your order reference and secret first. Clear this device?",
                    )
                  )
                    run(async () => {
                      await call("guestSession");
                      sessionStorage.removeItem(ref);
                      location.reload();
                    });
                }}
              >
                Clear family session
              </button>
            </div>
          )}
        </fieldset>
      </main>
    </>
  );
}
