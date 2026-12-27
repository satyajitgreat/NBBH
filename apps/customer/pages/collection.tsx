import {PrivateSlip,slipFields} from "../PrivateSlip";
import {SetChange} from "../SetChange";
import {TaskGuide} from "../../../packages/ui/TaskGuide";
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
const familyKey = "nbbh:familyOrders";
function storedOrders():string[] {
  try {
    const ids=JSON.parse(sessionStorage.getItem(familyKey)??"[]");
    if(Array.isArray(ids))return ids.filter(id=>typeof id==="string" && /^[0-9a-f-]{36}$/i.test(id));
  } catch {}
  return [];
}
const next: Record<string, string> = {
  DRAFT: "Check your selection and review the total. No stock has been reserved.",
  REVISION_REQUIRED: "Review the new quote. Your items are not reserved yet.",
  SUBMITTED: "Waiting for school review.",
  IN_REVIEW: "A staff member is checking your order.",
  APPROVED: "Choose cash and pay the cashier before your hold ends.",
  FUNDED: "Cash received. Collect your items from the packing desk.",
  PART_RELEASED:
    "Some items remain. Generate a fresh code at your next pickup.",
  REFUNDED: "Cash returned for the uncollected items. No further pickup is due.",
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
  const [siblings,setSiblings]=useState<{recipeId:string,exclude:string[],label:string}[]>([]);
  const seq = useRef(0);
  const [family,setFamily]=useState<string[]>([]);
  function resetChoice(){
    setSiblings([]);
    seq.current++;
    change("");variantSet("");setSecond("");setThird("");omit([]);
    show("");save("");fail("");pause(false);
  }
  function leaveOrder(){
    if(secret && !confirm("Save the private restore secret before switching. It will disappear. Continue?"))return false;
    resetChoice();
    setOrder(undefined);
    sessionStorage.removeItem(ref);
    return true;
  }
  function accept(x: any) {
    pause(false);
    seq.current++;
    const { secret: restoreSecret, proof: pickupProof, ...record } = x;
    setOrder(record);
    sessionStorage.setItem(ref, x.id);
    const ids=Array.from(new Set([...storedOrders(),x.id]));
    sessionStorage.setItem(familyKey,JSON.stringify(ids));
    setFamily(ids);
    choose(x.eventId);
    if (restoreSecret) save(restoreSecret);
    show(pickupProof ?? "");
    fail("");
  }
  useEffect(() => {
    let live = true;
    async function init() {
      setFamily(storedOrders());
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
    setSiblings([]);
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
    if (!order || ["CLOSED", "CANCELLED", "EXPIRED","REFUNDED"].includes(order.state))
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
          if(x.version>order.version||Boolean(x.paymentReview)!==Boolean(order.paymentReview)){accept(x);show("")}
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
          data-guide={label==="Class"?"class":label==="Second language"?"language":undefined}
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
      <Header school label="School collection" />
      <main id="main" tabIndex={-1} style={{ maxWidth: 720 }}>
        <a href="/" className="no-print">Family bookshop</a><TaskGuide/>
        <fieldset aria-busy={busy || !ready} disabled={busy || !ready || uncertain}>
          <h1 data-guide="school">{school || "Order your school set"}</h1>
          {alert}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          {family.length>0 && <div className="box stack">
            <strong>Family orders</strong>
            <small>Each order has a separate quote, payment and pickup code. Save each restore secret before switching.</small>
            {family.map((id,i)=><button key={id} className="light" disabled={order?.id===id}
              aria-current={order?.id===id ? "true" : undefined}
              onClick={()=>run(async()=>{
                if(secret && !confirm("Save this restore secret before switching orders. Continue?"))return;
                // Hide the previous child's one-time values before waiting for the network.
                seq.current++;
                save("");show("");
                const current=await call("track",{id});
                resetChoice();accept(current);
              })}>Order {i+1} · {id.slice(0,8)}</button>)}
            {order && <button onClick={leaveOrder}>Add another child</button>}
          </div>}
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
                    <summary data-guide="recover">Recover an existing order</summary>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const body=slipFields(new FormData(e.currentTarget));
                        run(async () => {
                          if(family.length && !confirm("Recovery starts a new session. Save all other restore secrets first. Continue?"))return;
                          const recovered=await call("recover",{body});
                          sessionStorage.removeItem(familyKey);
                          resetChoice();accept(recovered);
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
              {secret && <PrivateSlip key={order.id} id={order.id} secret={secret}/>}
              <span className="status">{order.state}</span>
              <p data-guide="track">{order.paymentReview?"Payment under review. Do not pay again. Take your receipt or payment reference to the service counter.":order.dispute?"Pickup paused for independent review. Take your receipt to the service counter.":order.accessHold?"Pickup paused for access verification. Please visit the service counter.":order.exception && order.state!=="REFUNDED"?"Pickup paused during refund review.":next[order.state]}</p>
              {order.exception && <p>{order.exception.state} · {money(order.exception.amountPaise)} · {order.exception.reason}</p>}
              {!order.accessHold && order.exception?.state==="AUTHORIZED" && <section className="box">
                <p>At the cash counter, check the refund amount and show this code only to the cashier. It expires in five minutes. Replacing it cancels the previous code.</p>
                {proof && <p className="no-print">Refund code · <strong data-testid="refund-code">{proof}</strong></p>}
                <button onClick={()=>act("refundProof")}>{proof?"Replace":"Generate"} refund code</button>
              </section>}
              {!order.exception && order.lastDecline && <p>Refund declined · {order.lastDecline}</p>}
              {order.expiresAt && (
                <small>Deadline {stamp(order.expiresAt)}</small>
              )}
            </div>
          )}
          {draft && event && (
            <div className="box stack">
              {siblings.map((child,i)=><div key={i}>Child {i+1} · {child.label}
                <button className="light" onClick={()=>setSiblings(siblings.filter((_,j)=>i!==j))}>Remove child {i+1}</button></div>)}
              {!!siblings.length && <strong>Choose set for child {siblings.length+1}</strong>}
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
                    <summary data-guide="items">Review items / Request changes</summary>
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
                  {siblings.length<4 && <button className="light" disabled={exclude.length===recipe.items.length}
                    onClick={()=>{
                      setSiblings([...siblings,{recipeId:recipe.recipeId,exclude,label:[recipe.classLabel,recipe.language2,recipe.language3].filter(Boolean).join(" · ")}]);
                      change("");variantSet("");setSecond("");setThird("");omit([]);
                    }}>Include this set and choose another child</button>}
                  <button data-guide="review"
                    disabled={exclude.length === recipe.items.length}
                    onClick={() =>
                      run(async () => {
                        let x = order;
                        if (!x) {
                          if(!family.length)await call("guestSession");
                          else await call("track",{id:family[0]});
                          x = await call("draft", { body: { eventId: event } });
                          accept(x);
                        }
                        accept(
                          await call("estimate", {
                            id: x.id,
                            version: x.version,
                            body: { recipeId: recipe.recipeId, exclude, ...(siblings.length?{siblings:siblings.map(({recipeId,exclude})=>({recipeId,exclude}))}:{}) },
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
              {order.childGroups ? order.childGroups.map((child:any,i:number)=><section key={i}>
                <h3>Child {i+1} · {[child.classLabel,child.language2,child.language3].filter(Boolean).join(" · ")}</h3>
                {order.collectedChildren?.includes(i+1)&&<p>Collected</p>}
                {order.refundedChildren?.includes(i+1)&&<p>Refunded</p>}
                {!order.paymentReview&&order.state==="APPROVED"&&child.items.length>1&&<details>
                  <summary>Change items for child {i+1}</summary>
                  <form onSubmit={e=>{e.preventDefault();const remove=new FormData(e.currentTarget).getAll("remove");if(remove.length&&confirm("Release all family reservations and request a new quote?"))act("amend",{childNumber:i+1,remove})}}>
                   {child.items.map((x:any)=><label key={x.skuId}><input name="remove" value={x.skuId} type="checkbox"/>Remove {x.title}</label>)}
                   <button>Request revised family quote</button>
                  </form>
                </details>}
                <Lines items={child.items}/><strong>Subtotal {money(child.totalPaise)}</strong>
                {!!child.exclude.length && <p>Removed · {child.exclude.join(", ")}</p>}
              </section>) : <>
              <h2>
                {order.classLabel} ·{" "}
                {[order.language2, order.language3].filter(Boolean).join(" / ")}
              </h2>
              {order.recipeVersion&&<p>{label(order)} · v{order.recipeVersion}</p>}
              <Lines items={order.items} />
              {order.exclude?.length > 0 && (
                <p className="note">Removed · {order.exclude.join(", ")}</p>
              )}
              </>}
              <div className="total row" data-guide="quote">
                Order total <b>{money(order.totalPaise)}</b>
              </div>
              {!order.paymentReview&&["DRAFT","APPROVED"].includes(order.state)&&<SetChange key={order.id+order.version} order={order} busy={busy} run={run} apply={x=>{
                change("");variantSet("");setSecond("");setThird("");omit([]);setSiblings([]);accept(x);
              }}/>}
              {order.state === "REVISION_REQUIRED" && order.previous && (
                <section className="stack">
                  <h3>What changed</h3>
                  <p>{order.changeReason}</p>
                  {order.previous.items.map((i: any) => {
                    const n = order.items.find((x: any) => x.skuId === i.skuId);
                    if (n?.pricePaise === i.pricePaise&&n?.quantity===i.quantity) return null;
                    return (
                      <p key={i.skuId}>
                        {i.title} · {i.quantity} × {money(i.pricePaise)} →{" "}
                        {n ? n.quantity+" × "+money(n.pricePaise) : "Removed"}
                      </p>
                    );
                  })}
                  <p>
                    Previous total {money(order.previous.totalPaise)} · Change{" "}
                    {money(order.totalPaise - order.previous.totalPaise)}
                  </p>
                  <button data-guide="consent"
                    onClick={() => act("submit", { quoteId: order.quoteId })}
                  >
                    Accept revised quote
                  </button>
                </section>
              )}
              {!order.paymentReview && !order.childGroups && order.state === "APPROVED" && order.items.length > 1 && (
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
                  {money(order.changePaise)}{" "}<a target="_blank" rel="noopener noreferrer" href={"/api/v1/guest/orders/"+encodeURIComponent(order.id)+"/receipt"}>Print original cash receipt (PDF)</a>
                </p>
              )}
              {order.invoiceId && <p>For returns, show this invoice ID and the original cash receipt at the counter. <strong>{order.invoiceId}</strong></p>}
              {order.refundHistory?.map((r:any)=><p key={r.id}>Cash refunded · {money(r.amountPaise)} · {r.childNumber?"Child "+r.childNumber:r.skuIds?.join(", ")??"Remaining items"}</p>)}
              {(order.state==="REFUNDED"||order.refundHistory?.length>0) && <a target="_blank" rel="noopener noreferrer" href={"/api/v1/guest/orders/"+encodeURIComponent(order.id)+"/bill"}>Print cash refund (PDF)</a>}
              {order.invoiceNumber && order.state!=="REFUNDED" && (
                <p>
                  Invoice {order.invoiceNumber} · {stamp(order.lastReleaseAt)}{" "}
                  <a data-guide="bill" href={"/api/v1/guest/orders/"+encodeURIComponent(order.id)+"/bill"}
                    target="_blank" rel="noopener noreferrer">Print bill (PDF)</a>
                </p>
              )}
              {draft && (
                <button data-guide="consent"
                  onClick={() => act("submit", { quoteId: order.quoteId })}
                >
                  Accept this quote and submit
                </button>
              )}
              {!order.paymentReview && order.state === "APPROVED" &&
                (order.cashDue ? (
                  <p className="note">Cash still due</p>
                ) : (
                  <button onClick={() => act("tender")}>
                    Pay cash at pickup
                  </button>
                ))}
              {order.dispute && <p role="status">Case {order.dispute.id} · {order.dispute.category} · {order.dispute.state}</p>}
              {!order.dispute && !order.accessHold && !order.exception && ["FUNDED", "PART_RELEASED"].includes(order.state) && (
                <details>
                  <summary>Report a payment or pickup problem</summary>
                  <p>Reporting a problem cancels your pickup code and pauses collection. Your payment and remaining items stay on record.</p>
                  <form onSubmit={e=>{
                    e.preventDefault();
                    const category=new FormData(e.currentTarget).get("category");
                    if(confirm("Pause pickup and request an independent check?"))act("guestDispute",{category});
                  }}>
                    <label>Problem type<select name="category">
                      <option value="PAYMENT">Payment or receipt</option>
                      <option value="PICKUP">Pickup or collection</option>
                      <option value="CONTENTS">Missing or incorrect contents</option>
                    </select></label>
                    <button>Pause pickup for review</button>
                  </form>
                </details>
              )}
              {!order.dispute && !order.accessHold && !order.exception && ["FUNDED", "PART_RELEASED"].includes(order.state) && (
                <>
                  {order.resolvedDispute && <p>Case {order.resolvedDispute} reviewed. Generate a new code for collection.</p>}
                  <p>{order.packed ? "Packed" : "Waiting for packing"}</p>
                  <h3>Still to collect</h3>
                  <Lines items={order.items.filter((i:any)=>!i.released).map((i:any)=>({...i,quantity:i.quantity-(i.issuedQuantity??0)-(i.refundedQuantity??0)})).filter((i:any)=>i.quantity>0)} />
                  {proof && <div className="bill no-print">Pickup code · {proof}</div>}
                  <button onClick={() => act("proof")}>
                    {proof ? "Replace" : "Generate"} pickup code
                  </button>
                  {order.childGroups&&(!order.seals||order.childBags)&&(!order.items.some((x:any)=>x.released)||order.collectedChildren)&&
                    order.childGroups.map((_:any,k:number)=>!order.collectedChildren?.includes(k+1)&&!order.refundedChildren?.includes(k+1)&&
                      <button key={k} className="warn" onClick={()=>{
                        const reason=prompt("Pause pickup and request repayment for this child only. Enter a reason.");
                        if(reason)act("guestRefund",{reason,childNumber:k+1});
                      }}>Request refund for child {k+1}</button>)}
                  {!order.childGroups&&!order.seals&&<details><summary>Request a refund for selected titles</summary>
                    <form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget),skuIds=f.getAll("sku");
                      if(skuIds.length&&confirm("Pause pickup for review of the selected titles?"))act("guestRefund",{reason:f.get("reason"),skuIds})}}>
                      {order.items.filter((x:any)=>!x.released&&!x.refundedQuantity).map((x:any)=><label key={x.skuId}><input type="checkbox" name="sku" value={x.skuId}/>{x.title} × {x.quantity}</label>)}
                      <label>Reason for selected refund<input required minLength={3} name="reason"/></label>
                      <button>Submit selected titles</button>
                    </form></details>}
                  <button className="warn" onClick={()=>{
                    const reason=prompt("Request cash back for all uncollected books? Pickup will pause. Enter the reason.");
                    if(reason)act("guestRefund",{reason});
                  }}>Request refund of uncollected items</button>
                </>
              )}
            </div>
          )}
          {(order || family.length>0) && (
            <div className="actions">
              {[
                "DRAFT",
                "SUBMITTED",
                "IN_REVIEW",
                "APPROVED",
                "REVISION_REQUIRED",
              ].includes(order?.state) && !order?.paymentReview && (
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
                      sessionStorage.removeItem(familyKey);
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
