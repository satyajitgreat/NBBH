import {LanguageSelect,useText,usePrintQuery} from "../Language";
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
  const t=useText();
  const printQuery=usePrintQuery();
  const [volatile,warn]=useState(false);
  function store(key:string,value?:string){
    try {
      if(value===undefined)sessionStorage.removeItem(key);
      else sessionStorage.setItem(key,value);
    } catch {warn(true)}
  }
  const [attempt,retry]=useState(0);
  const [blocked,block]=useState(false);
  const unknown="Status unknown. Reconnect and check this order.";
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
  const { run, alert, busy, lock } = useTask(t);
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
    if(secret && !confirm(t("Save the private restore secret before switching. It will disappear. Continue?")))return false;
    resetChoice();
    setOrder(undefined);
    store(ref);
    return true;
  }
  function accept(x: any,replaceFamily=false) {
    pause(false);
    seq.current++;
    const { secret: restoreSecret, proof: pickupProof, ...record } = x;
    setOrder(record);

    choose(x.eventId);
    if (restoreSecret) save(restoreSecret);
    show(pickupProof ?? "");
    const ids=Array.from(new Set([...(replaceFamily?[]:family.length?family:storedOrders()),x.id]));
    setFamily(ids);
    store(ref,x.id);
    store(familyKey,JSON.stringify(ids));
    fail("");
  }
  useEffect(() => {
    let live = true;
    async function init() {
      setFamily(storedOrders());
      let id:string|null=null;
      try {id=sessionStorage.getItem(ref)} catch {warn(true)}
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
        if (live) {
          if(id && ![401,403,404].includes((e as any).status)){
            block(true);fail(unknown);
          }else fail(id?"Your family session ended. Reopen this page and use the order reference and restore secret.":explain(e));
        }
      } finally {
        if (live) start(true);
      }
    }
    init();
    return () => {
      live = false;
    };
  }, [attempt]);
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
  }, [event,order?.listReplaced]);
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
        if(uncertain||page.resetRequired||Date.now()-lastRead>=6000||
            page.items.some((x:any)=>x.aggregateId===order.id&&Number(x.revision)>order.version)){
          const x=await call("track",{id:order.id});
          if(!live||n!==seq.current||lock.current)return;
          lastRead=Date.now();
          if(x.version>order.version||Boolean(x.listReplaced)!==Boolean(order.listReplaced)||Boolean(x.paymentReview)!==Boolean(order.paymentReview)){accept(x);show("")}
          else {pause(false);fail("")}
        }
        cursor=page.nextCursor??undefined;
      }catch(e){
        if(!live||n!==seq.current||lock.current)return;
        cursor=undefined;lastRead=0;pause(true);show("");
        fail(unknown);
      }finally{checking=false}
    }
    const t=setInterval(checkOrder,2000);
    return ()=>{live=false;clearInterval(t)};
  }, [order,uncertain]);
  function act(op: Operation, body: unknown = {}) {
    run(async () =>
      {
        try{accept(await call(op,{id:order.id,version:order.version,body}))}
        catch(e:any){
          if(e.code==="RECIPE_REPLACED"){
            accept(await call("track",{id:order.id}));
            load((await call("catalogue",{id:event})).items);
            change("");variantSet("");setSecond("");setThird("");omit([]);
            throw Error("The school published a new booklist. Select your class and review a new quote.");
          }
          if(!e.status || e.status===412){pause(true);show("");fail(unknown);return}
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
  const refreshQuote = order?.listReplaced &&
    ["DRAFT","SUBMITTED","IN_REVIEW","REVISION_REQUIRED"].includes(order.state);
  const draft = !order || order.state === "DRAFT" || refreshQuote;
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
        {t(label)}
        <select
          data-guide={label==="Class"?"class":label==="Second language"?"language":undefined}
          value={value}
          onChange={(e) => {
            set(e.target.value);
            omit([]);
          }}
        >
          <option value="">{t("Choose…")}</option>
          {[...new Set(options.filter(Boolean))].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
    );
  const school = events.find((e) => e.id === event)?.name;
  return (
    <>
      <Header school label={t("School collection")} />
      <main id="main" tabIndex={-1} style={{ maxWidth: 720 }}>
        <LanguageSelect/>
        {volatile && <p role="alert">{t("Browser storage unavailable. Save your order reference and private restore secret before leaving.")}</p>}
        {uncertain && <button onClick={()=>location.reload()}>{t("Reopen order")}</button>}
        {blocked && <button disabled={!ready} onClick={()=>{start(false);block(false);fail("");retry(n=>n+1)}}>{t("Retry saved order")}</button>}
        <a href="/" className="no-print">{t("Family bookshop")}</a><TaskGuide/>
        <fieldset aria-busy={busy || !ready} disabled={busy || !ready || uncertain || blocked}>
          <h1 data-guide="school">{school || t("Order your school set")}</h1>
          {alert}
          {error && (
            <p role="alert" className="error">
              {t(error)}
            </p>
          )}
          {family.length>0 && <div className="box stack">
            <strong>{t("Family orders")}</strong>
            <small>{t("Each order has a separate quote, payment and pickup code. Save each restore secret before switching.")}</small>
            {family.map((id,i)=><button key={id} className="light" disabled={order?.id===id}
              aria-current={order?.id===id ? "true" : undefined}
              onClick={()=>run(async()=>{
                if(secret && !confirm(t("Save this restore secret before switching orders. Continue?")))return;
                // Hide the previous child's one-time values before waiting for the network.
                seq.current++;
                save("");show("");
                const current=await call("track",{id});
                resetChoice();accept(current);
              })}>{t("Order")} {i+1} · {id.slice(0,8)}</button>)}
            {order && <button onClick={leaveOrder}>{t("Add another child")}</button>}
          </div>}
          {!ready
            ? "Loading…"
            : !order && (
                <div className="box stack">
                  <label>
                    {t("School")}
                    <select
                      value={event}
                      onChange={(e) => choose(e.target.value)}
                    >
                      <option value="">{t("Select a school")}</option>
                      {events.map((e) => (
                        <option value={e.id} key={e.id}>
                          {e.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {!events.length && <p>No active events</p>}
                  <details>
                    <summary data-guide="recover">{t("Recover an existing order")}</summary>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const body=slipFields(new FormData(e.currentTarget));
                        run(async () => {
                          if(family.length && !confirm(t("Recovery starts a new session. Save all other restore secrets first. Continue?")))return;
                          const recovered=await call("recover",{body});
                          store(familyKey);setFamily([]);
                          resetChoice();accept(recovered,true);
                        });
                      }}
                    >
                      <label>
                        {t("Order reference")}
                        <input required name="id" />
                      </label>
                      <label>
                        {t("Private restore secret")}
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
            <div className="box stack">
              <span className="tag">{t("Order reference")}</span>
              <strong>{order.id}</strong>
              {secret && <PrivateSlip key={order.id} id={order.id} secret={secret}/>}
              <span className="status">{order.state}</span>
              <p data-guide="track">{t(order.paymentReview?"Payment under review. Do not pay again. Take your receipt or payment reference to the service counter.":order.dispute?"Pickup paused for independent review. Take your receipt to the service counter.":order.accessHold?"Pickup paused for access verification. Please visit the service counter.":order.exception && order.state!=="REFUNDED"?"Pickup paused during refund review.":order.state==="CLOSED" && order.refundHistory?.length?"Collection complete. Some copies were refunded.":next[order.state]??order.state)}</p>
              {order.exception && <p>{order.exception.state} · {money(order.exception.amountPaise)} · {order.exception.reason}</p>}
              {!order.accessHold && order.exception?.state==="AUTHORIZED" && <section className="box">
                <p>{t("At the cash counter, check the refund amount and show this code only to the cashier. It expires in five minutes. Replacing it cancels the previous code.")}</p>
                {proof && <p className="no-print">{t("Refund code")} · <strong data-testid="refund-code">{proof}</strong></p>}
                <button onClick={()=>act("refundProof")}>{t(proof?"Replace refund code":"Generate refund code")}</button>
              </section>}
              {!order.exception && order.lastDecline && <p>{t("Refund declined")} · {order.lastDecline}</p>}
              {order.expiresAt && (
                <small>{t("Deadline")} {stamp(order.expiresAt)}</small>
              )}
            </div>
          )}
          {refreshQuote && <p className="note" role="status">
            {t("The school changed a booklist. Choose every child's set again and review the new quote. Your order reference stays the same. The earlier quote below cannot be accepted.")}
          </p>}
          {order?.listReplaced && order.state==="APPROVED" && <p className="note">
            A newer list is available. Your existing reservation is valid until its deadline.
            Check the editions with the school before paying.
          </p>}
          {draft && event && (
            <div className="box stack">
              {siblings.map((child,i)=><div key={i}>{t("Child")} {i+1} · {child.label}
                <button className="light" onClick={()=>setSiblings(siblings.filter((_,j)=>i!==j))}>{t("Remove")} child {i+1}</button></div>)}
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
                    <summary data-guide="items">{t("Review items / Request changes")}</summary>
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
                    {t("Estimate")}{" "}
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
                    }}>{t("Include this set and choose another child")}</button>}
                  <button data-guide="review"
                    disabled={exclude.length === recipe.items.length ||
                      (refreshQuote && order.childGroups && siblings.length+1!==order.childGroups.length)}
                    onClick={() =>
                      run(async () => {
                        let x = order;
                        if (!x) {
                          if(!family.length)await call("guestSession");
                          else await call("track",{id:family[0]});
                          x = await call("draft", { body: { eventId: event } });
                          accept(x);
                        }
                        try{
                          accept(await call("estimate", {
                            id: x.id,
                            version: x.version,
                            body: { recipeId: recipe.recipeId, exclude, ...(siblings.length?{siblings:siblings.map(({recipeId,exclude})=>({recipeId,exclude}))}:{}) },
                          }));
                        }catch(e:any){
                          if(e.status && e.status!==412)throw e;
                          // The server may already have committed this version.
                          // Resume only after reading its authoritative state.
                          pause(true);show("");fail(unknown);
                        }
                      })
                    }
                  >
                    {t("Review quote")}
                  </button>
                </>
              )}
            </div>
          )}
          {order?.items && (
            <div className="box stack">
              {order.childGroups ? order.childGroups.map((child:any,i:number)=><section key={i}>
                <h3>{t("Child")} {i+1} · {[child.classLabel,child.language2,child.language3].filter(Boolean).join(" · ")}</h3>
                {order.collectedChildren?.includes(i+1)&&<p>{t("Collected")}</p>}
                {order.refundedChildren?.includes(i+1)&&<p>{t("Refunded")}</p>}
                {!order.listReplaced&&!order.paymentReview&&order.state==="APPROVED"&&child.items.length>1&&<details>
                  <summary>{t("Change items for child")} {i+1}</summary>
                  <form onSubmit={e=>{e.preventDefault();const remove=new FormData(e.currentTarget).getAll("remove");if(remove.length&&confirm(t("Release all family reservations and request a new quote?")))act("amend",{childNumber:i+1,remove})}}>
                   {child.items.map((x:any)=><label key={x.skuId}><input name="remove" value={x.skuId} type="checkbox"/>{t("Remove")} {x.title}</label>)}
                   <button>{t("Request revised family quote")}</button>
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
                {t("Order total")} <b>{money(order.totalPaise)}</b>
              </div>
              {!order.listReplaced&&!order.paymentReview&&["DRAFT","APPROVED"].includes(order.state)&&<SetChange key={order.id+order.version} order={order} busy={busy} run={run} apply={x=>{
                change("");variantSet("");setSecond("");setThird("");omit([]);setSiblings([]);accept(x);
              }}/>}
              {!refreshQuote && order.state === "REVISION_REQUIRED" && order.previous && (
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
                    {t("Accept revised quote")}
                  </button>
                </section>
              )}
              {!order.listReplaced && !order.paymentReview && !order.childGroups && order.state === "APPROVED" && order.items.length > 1 && (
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
                  {t("Cash receipt")} · {order.receiptId} · {t("Change")}{" "}
                  {money(order.changePaise)}{" "}<a target="_blank" rel="noopener noreferrer" href={"/api/v1/guest/orders/"+encodeURIComponent(order.id)+"/receipt"+printQuery}>{t("Print original cash receipt (PDF)")}</a>
                </p>
              )}
              {order.invoiceId && <p>{t("For returns, show this invoice ID and the original cash receipt at the counter.")} <strong>{order.invoiceId}</strong></p>}
              {order.refundHistory?.map((r:any)=><p key={r.id}>{t("Cash refunded")} · {money(r.amountPaise)} · {r.childNumber?t("Child")+" "+r.childNumber:r.skuIds?.join(", ")??t("Remaining items")}</p>)}
              {(order.state==="REFUNDED"||order.refundHistory?.length>0) && <a target="_blank" rel="noopener noreferrer" href={"/api/v1/guest/orders/"+encodeURIComponent(order.id)+"/bill"+printQuery}>{t("Print cash refund (PDF)")}</a>}
              {order.invoiceNumber && order.state!=="REFUNDED" && (
                <p>
                  {t("Invoice")} {order.invoiceNumber} · {stamp(order.lastReleaseAt)}{" "}
                  <a data-guide="bill" href={"/api/v1/guest/orders/"+encodeURIComponent(order.id)+"/bill"+printQuery}
                    target="_blank" rel="noopener noreferrer">{t("Print bill (PDF)")}</a>
                </p>
              )}
              {draft && !refreshQuote && (
                <button data-guide="consent"
                  onClick={() => act("submit", { quoteId: order.quoteId })}
                >
                  {t("Accept this quote and submit")}
                </button>
              )}
              {!order.paymentReview && order.state === "APPROVED" &&
                (order.cashDue ? (
                  <p className="note">{t("Cash still due")}</p>
                ) : (
                  <button onClick={() => act("tender")}>
                    {t("Pay cash at pickup")}
                  </button>
                ))}
              {order.dispute && <p role="status">Case {order.dispute.id} · {order.dispute.category} · {order.dispute.state}</p>}
              {!order.dispute && !order.accessHold && !order.exception && ["FUNDED", "PART_RELEASED"].includes(order.state) && (
                <details>
                  <summary>{t("Report a payment or pickup problem")}</summary>
                  <p>{t("Reporting a problem cancels your pickup code and pauses collection. Your payment and remaining items stay on record.")}</p>
                  <form onSubmit={e=>{
                    e.preventDefault();
                    const category=new FormData(e.currentTarget).get("category");
                    if(confirm(t("Pause pickup and request an independent check?")))act("guestDispute",{category});
                  }}>
                    <label>{t("Problem type")}<select name="category">
                      <option value="PAYMENT">{t("Payment or receipt")}</option>
                      <option value="PICKUP">{t("Pickup or collection")}</option>
                      <option value="CONTENTS">{t("Missing or incorrect contents")}</option>
                    </select></label>
                    <button>{t("Pause pickup for review")}</button>
                  </form>
                </details>
              )}
              {!order.dispute && !order.accessHold && !order.exception && ["FUNDED", "PART_RELEASED"].includes(order.state) && (
                <>
                  {order.resolvedDispute && <p>Case {order.resolvedDispute} reviewed. Generate a new code for collection.</p>}
                  <p>{order.packed ? "Packed" : "Waiting for packing"}</p>
                  <h3>{t("Still to collect")}</h3>
                  <Lines items={order.items.filter((i:any)=>!i.released).map((i:any)=>({...i,quantity:i.quantity-(i.issuedQuantity??0)-(i.refundedQuantity??0)})).filter((i:any)=>i.quantity>0)} />
                  {proof && <div className="bill no-print">{t("Pickup code")} · {proof}</div>}
                  <button onClick={() => act("proof")}>
                    {t(proof?"Replace pickup code":"Generate pickup code")}
                  </button>
                  {order.childGroups&&(!order.seals||order.childBags)&&(!order.items.some((x:any)=>x.released)||order.collectedChildren)&&
                    order.childGroups.map((_:any,k:number)=>!order.collectedChildren?.includes(k+1)&&!order.refundedChildren?.includes(k+1)&&
                      <button key={k} className="warn" onClick={()=>{
                        const reason=prompt(t("Pause pickup and request repayment for this child only. Enter a reason."));
                        if(reason)act("guestRefund",{reason,childNumber:k+1});
                      }}>{t("Request refund for child")} {k+1}</button>)}
                  {!order.childGroups&&!order.seals&&<details><summary>{t("Request a refund for selected titles")}</summary>
                    <form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget),skuIds=f.getAll("sku");
                      if(skuIds.length&&confirm(t("Pause pickup for review of the selected titles?")))act("guestRefund",{reason:f.get("reason"),skuIds})}}>
                      {order.items.filter((x:any)=>!x.released&&!x.refundedQuantity).map((x:any)=><label key={x.skuId}><input type="checkbox" name="sku" value={x.skuId}/>{x.title} × {x.quantity}</label>)}
                      <label>{t("Reason for selected refund")}<input required minLength={3} name="reason"/></label>
                      <button>{t("Submit selected titles")}</button>
                    </form></details>}
                  <button className="warn" onClick={()=>{
                    const reason=prompt(t("Request cash back for all uncollected books? Pickup will pause. Enter the reason."));
                    if(reason)act("guestRefund",{reason});
                  }}>{t("Request refund of uncollected items")}</button>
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
                    const reason = prompt(t("Why are you withdrawing?"));
                    if (reason) act("withdraw", { reason });
                  }}
                >
                  {t("Withdraw")}
                </button>
              )}
              <button
                className="light"
                onClick={() => {
                  if (
                    confirm(
                      t("Save your order reference and secret first. Clear this device?"),
                    )
                  )
                    run(async () => {
                      await call("guestSession");
                      store(ref);
                      store(familyKey);
                      location.reload();
                    });
                }}
              >
                {t("Clear family session")}
              </button>
            </div>
          )}
        </fieldset>
      </main>
    </>
  );
}
