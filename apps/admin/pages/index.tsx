import { requireExplicitAction, resetVerification } from "../explicitAction";
import {PrintLink} from "../PrintLanguage";
import {RouteAgreements,SettlementForm} from "../RouteAgreements";
import {RouteChecks} from "../RouteChecks";
import {CollectionHistory} from "../CollectionHistory";
import {Attribution} from "../Attribution";
import {SchoolRegister} from "../SchoolRegister";
import {Custody,Count} from "../Custody";
import {countTotal,type Piece} from "../../../packages/cash";
import {CheckPayee} from "../Payee";
import {TaskGuide} from "../../../packages/ui/TaskGuide";
import {GuestCashHistory} from "../GuestCashHistory";
import {ReturnHistory} from "../ReturnHistory";
import {ExchangeQueue} from "../ExchangeQueue";
import {Controls} from "../Controls";
import { FinanceOverview } from "../FinanceOverview";
import { Settlements } from "../Settlements";
import { WorkOrders } from "../WorkOrders";
import { Requisitions } from "../Requisitions";
import { Planning, Forecast } from "../Planning";
import { Scanner } from "../Scanner";
import { Packing } from "../Packing";
import { Curriculum } from "../Curriculum";
import { SchoolSetup } from "../SchoolSetup";
import { FamilyShop } from "../FamilyShop";
import { FamilyReplay } from "../FamilyJourney";
import { ReceiptLink } from "../ReceiptPreview";
import { QuotationSimulator } from "../QuotationSimulator";
import { Suppliers } from "../Suppliers";
import { BankReconciliation } from "../BankReconciliation";
import { Finance } from "../Finance";
import { StaffNavigation } from "../StaffNavigation";
import { Aliases } from "../Aliases";
import { Imports } from "../Imports";
import { Enrollment, StaffAccess } from "../Access";
import { PaidPickups, PickupWatch, Handover } from "../Pickup";
import { FamilyRelease } from "../FamilyRelease";
import { familyGroups, remainingItems } from "../../../packages/family-pickup";
import { StockDesk } from "../StockDesk";
import { Dock } from "../Dock";
import { Fulfilment } from "../Fulfilment";
import { MobileChecks } from "../MobileHandover";
import { DeliveryExceptions } from "../DeliveryExceptions";
import { ReturnInspection } from "../ReturnInspection";
import { Workflow } from "../Workflow";
import { EasternCarrier } from "../EasternCarrier";
import React, { useEffect, useState, useRef } from "react";
import { call, Operation } from "../../../packages/api-client";
import {
  Header,
  Amount,
  Lines,
  money,
  paise,
  stamp,
  explain,
  useTask,
} from "../../../packages/ui/shared";
type User = {
  userId: string;
  role: string;
  locations: string[];
  activeShiftId?: string;
  deviceId: string;
};
type Product = {
  suggestion?: boolean;
  skuId: string;
  title: string;
  pricePaise: number;
  available: number;
};
type Line = Product & { quantity: number; later?: boolean };
const uid = () => crypto.randomUUID();
const loc = (u: User) => u.locations[0];
const pendingKey = (u: User) => "nbbh:pending:" + u.userId + ":" + u.deviceId;
const getPending = (u: User) => {
  try {
    const raw = localStorage.getItem(pendingKey(u));
    if (raw === null) return null;
    const pending = JSON.parse(raw);
    if (typeof pending?.key === "string" && pending.key &&
        typeof pending.body?.saleIntentId === "string" &&
        typeof pending.body?.quoteId === "string" &&
        typeof pending.body?.shiftId === "string" &&
        Number.isInteger(pending.version) &&
        Array.isArray(pending.body.tenders) && pending.body.tenders.length &&
        Array.isArray(pending.lines) && Array.isArray(pending.bags)) return pending;
  } catch {
    // Treat unreadable evidence as unresolved. Never overwrite it with a new sale.
  }
  return { unreadable: true };
};
function clearPending(u: User, key: string) {
  if (getPending(u)?.key === key) localStorage.removeItem(pendingKey(u));
}
function useStaffCommand() {
  const keys = useRef(new Map<string, {intent:string; key:string}>());
  return async (op: Operation, options: {id?:string; version?:number; body?:unknown}) => {
    const scope = op + "/" + (options.id ?? "");
    const intent = JSON.stringify(options);
    const prior = keys.current.get(scope);
    const attempt = prior?.intent === intent ? prior : { intent, key: uid() };
    keys.current.set(scope, attempt);
    const result = await call(op, { ...options, key: attempt.key });
    if (keys.current.get(scope) === attempt) keys.current.delete(scope);
    return result;
  };
}
export default function Staff() {
  const [u, user] = useState<User | null>(),
    { run, alert, busy } = useTask();
  useEffect(() => {
    call("me")
      .then(user)
      .catch(() => user(null));
    const reset = (e: PageTransitionEvent) => {
      if (e.persisted) location.reload();
    };
    const hide = () => { document.body.style.visibility="hidden"; };
    const changed = (e:StorageEvent) => {
      if(e.key==="nbbh:session-change"){ hide(); location.reload(); }
    };
    window.addEventListener("storage",changed);
    window.addEventListener("pagehide",hide);
    window.addEventListener("pageshow", reset);
    return () => {
      window.removeEventListener("storage",changed);
      window.removeEventListener("pagehide",hide);
      window.removeEventListener("pageshow", reset);
    };
  }, []);
  useEffect(() => {
    if (!u) return;
    let active = true, verifying = false;
    const verify = () => {
      if (document.hidden || verifying) return;
      verifying = true;
      call("me")
        .then((m) => {
          if (!active) return;
          if (m.userId !== u.userId || m.role !== u.role || m.deviceId !== u.deviceId ||
              JSON.stringify(m.locations) !== JSON.stringify(u.locations) ||
              m.activeShiftId !== u.activeShiftId) location.reload();
        })
        .catch(() => { if (active) user(null); })
        .finally(() => { verifying = false; });
    };
    const t = setInterval(verify, 30000);
    document.addEventListener("visibilitychange", verify);
    return () => {
      active = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", verify);
    };
  }, [u]);
  return (
    <>
      <Header label="Staff desk">
        {u && (
          <>
            <span>
              {u.userId} · {u.role}
            </span>
            <button
              className="light"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await call("logout");
                  user(null);
                  localStorage.setItem("nbbh:session-change",uid());
                })
              }
            >
              Sign out
            </button>
          </>
        )}
      </Header>
      <main id="main" tabIndex={-1} className="stack">
        {alert}
        {u === null && <Enrollment />}
        {u === undefined ? (
          <p>Checking session…</p>
        ) : !u ? (
          <form
            className="box narrow"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              run(async () => {
                if (!f.get("otp")) f.delete("otp");
                await call("login", { body: Object.fromEntries(f) });
                localStorage.setItem("nbbh:session-change",uid());
                user(await call("me"));
              });
            }}
          >
            <span className="tag">Employee access</span>
            <h1>Sign in to your desk</h1>
            <label>
              Staff ID
              <input name="userId" required autoComplete="username" />
            </label>
            <label>
              Password
              <input
                type="password"
                name="password"
                required
                autoComplete="current-password"
              />
            </label>
            <label>Authenticator code
              <input name="otp" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" />
            </label>
            <button disabled={busy}>Sign in</button>
          </form>
        ) : (
          <Desk key={JSON.stringify([u.userId,u.role,u.deviceId,u.locations])} u={u} refresh={async () => user(await call("me"))} />
        )}
      </main>
    </>
  );
}
function Desk({ u, refresh }: { u: User; refresh: () => Promise<void> }) {
  const send = useStaffCommand();
  const [float, setFloat] = useState(""),
    [pieces,setPieces]=useState<Piece[]>([]),
    [closed, close] = useState(false);
  const { run, alert, busy } = useTask();
  const cashier = u.role === "CASHIER",
    admin = u.role === "ADMIN",
    warehouse = u.role === "WAREHOUSE";
  const queue =
    ["REVIEWER", "PACKER"].includes(u.role) || (cashier && loc(u) !== "shop");
  const [view, tab] = useState(
    admin
      ? "Finance"
      : cashier
        ? "Checkout"
        : queue
          ? "Orders"
          : warehouse
            ? "Receive"
            : "Restock",
  );
  const [problem, setProblem] = useState("");
  const [returnId, focusReturn] = useState("");
  const reportDelivery = (bag:string) => {setProblem(bag); tab("Delivery exceptions")};
  if (cashier && !u.activeShiftId && !getPending(u))
    return (
      <><form
        className="box narrow"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            await send("openShift", {
              body: {
                locationId: loc(u),
                deviceId: u.deviceId,
                openingCashPaise: paise(float),
              },
            });
            await refresh();
          });
        }}
      >
        {closed && (
          <p className="status">
            Blind count submitted. Await independent review.
          </p>
        )}
        <h1>Open shift</h1>
        <p>Location · {loc(u)}</p>
        <Amount label="Opening cash" value={float} set={setFloat} />
        {alert}
        <button disabled={busy}>Open shift</button>
      </form>
      {queue && <details className="box">
        <summary>Practise family pickup without opening a shift</summary>
        <FamilyReplay navigate={tab}/>
      </details>}
      <Custody u={u}/></>
    );
  const tabs = [
    ...(admin || warehouse || u.role === "MANAGER" ? ["Mobile handover","Delivery exceptions","Return inspection"] : []),
    ...(admin
      ? [
          "Finance",
          "Staff access",
          "Administration",
          "Pickup review",
          "Trade",
          "Supplier ledger",
          "Bank reconciliation",
          "School setup",
          "Family bookshop",
          "Booklists",
          "Economics",
          "Quotation simulator",
          "Approvals",
          "Audit",
          "Imports",
          "Search names",
        ]
      : []),
    ...(cashier ? ["Checkout", "Paid pickups", "Return"] : []),
    ...(warehouse || u.role === "PACKER" ? ["Hand over"] : []),
    ...(queue ? ["Orders"] : []),
    ...(admin || queue ? ["Family pickup replay"] : []),
    ...(warehouse ? ["Receive", "Seal","Packing bench"] : []),
    ...(admin || warehouse || u.role === "MANAGER" ? ["Stock control","Live workflow","Eastern Carrier replay","Carton sorting","Packing & dispatch","School receiving"] : []),
    "Restock",
    ...(!admin ? ["Import old records"] : []),
    ...(admin||cashier?["Cash custody"]:[]),
    ...(cashier ? ["Close shift"] : []),
  ];
  return (
    <>
      <div className="deskFrame">
      <a className="skip-link no-print" href="#active-section">Skip desk navigation</a>
      <StaffNavigation tabs={tabs} view={view} select={v=>{setProblem("");focusReturn("");tab(v)}}/>
      <div className="deskBody stack">
      <div className="row deskTitle">
        <h1>{admin ? "Business overview" : loc(u)}</h1>
        {cashier && <small>Shift · {u.activeShiftId}</small>}
      </div>
      <TaskGuide tabs={tabs} open={v=>{setProblem("");focusReturn("");tab(v)}}/>
            <span id="active-section" tabIndex={-1} className="section-anchor no-print" aria-live="polite">Current section · {view}</span>
      {alert}
      {cashier && (
        <div hidden={view !== "Checkout"}>
          {u.activeShiftId&&<CheckPayee key={u.activeShiftId}/>}
          <Counter key={u.activeShiftId} u={u} />
        </div>
      )}
      {view==="Cash custody"&&<Custody u={u}/>}
      {view === "Close shift" && cashier && (
        <form
          className="box"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              if (getPending(u))
                throw Error("Resolve the pending checkout first.");
              await send("closeShift", {
                id: u.activeShiftId,
                version: 1,
                body: { countPaise: countTotal(pieces),pieces },
              });
              setPieces([]);
              setFloat("");
              close(true);
              tab("Checkout");
              await refresh();
            });
          }}
        >
          <h2>Blind count</h2>
          <Count pieces={pieces} set={setPieces}/>
          <button disabled={busy}>Submit count and close</button>
        </form>
      )}
      {view === "Orders" && queue && <Queue u={u} />}
      {view==="Packing bench"&&warehouse&&<Packing location={loc(u)} user={u}/>}
      {view === "School setup" && admin && <SchoolSetup user={u.userId} navigate={tab}/>}
      {view === "Quotation simulator" && admin && <QuotationSimulator key={u.userId} userId={u.userId}/>}
      {view === "Family bookshop" && admin && <FamilyShop navigate={tab}/>}
      {view === "Family pickup replay" && (admin||queue) && <FamilyReplay navigate={tab}/>}
      {view === "Booklists" && admin && <Curriculum user={u.userId}/>}
      {view === "Supplier ledger" && admin && <Suppliers user={u.userId}/>}
      {view === "Bank reconciliation" && admin && <BankReconciliation user={u.userId}/>}
      {view === "Trade" && admin && <Trade user={u.userId} />}
      {view === "Stock control" && <StockDesk user={u} />}
      {view === "Delivery exceptions" && (admin || warehouse || u.role==="MANAGER") && (
        <DeliveryExceptions user={u} initial={problem} onInspect={id=>{focusReturn(id);tab("Return inspection")}} />
      )}
      {view === "Return inspection" && (admin || warehouse || u.role==="MANAGER") && (
        <ReturnInspection user={u} initial={returnId} />
      )}
      {view === "Mobile handover" && warehouse && (
        <Fulfilment user={u} receiving mobile onProblem={reportDelivery} />
      )}
      {view === "Mobile handover" && (admin || u.role === "MANAGER") && (
        <MobileChecks user={u} />
      )}
      {view === "Carton sorting" && <Dock user={u}/>}
      {view === "Live workflow" && <Workflow user={u} navigate={tab}/>}
      {view === "Eastern Carrier replay" && (admin || warehouse || u.role === "MANAGER") && (
        <EasternCarrier user={u} navigate={tab} />
      )}
      {(view === "Packing & dispatch" || view === "School receiving") && (
        <Fulfilment key={view} user={u} receiving={view === "School receiving"} onProblem={reportDelivery} />
      )}
      {view === "Hand over" && <Handover familyAllowed={u.role === "PACKER"} />}
      {view === "Paid pickups" && <PaidPickups />}
      {view === "Pickup review" && admin && <PickupWatch />}
      {view==="Administration" && admin && <Controls user={u.userId}/>}
      {view === "Staff access" && admin && <StaffAccess userId={u.userId}/>}
      {["Imports","Import old records"].includes(view) && <Imports admin={admin} user={u.userId}/>}
      {view==="Search names"&&admin&&<Aliases location={loc(u)}/>}
      {(Object.hasOwn(lists,view) || Object.hasOwn(forms,view)) && <Tools key={view} view={view} u={u} navigate={tab}/>}
      <small className="no-print">
        Web checkout accepts cash and manual card tenders. Live UPI is disabled. Task guidance opens existing screens.
        Local invoice review is available in Administration.
      </small>
      </div>
      </div>
    </>
  );
}
function PriceChanges({ groups }: { groups: any[] }) {
  return (
    <>
      {groups?.map((g: any) => {
        const p = g.pricing;
        if (!p?.rateBps) return null;
        return (
          <div key={g.bagId} className="note">
            <b>
              {g.bagId} · {p.rateBps / 100}% full-set discount{" "}
              {p.eligible ? "applied" : "removed"}
            </b>
            {p.eligible ? (
              <p>
                Saved {money(p.discountPaise)} · Set total {money(p.netPaise)}
              </p>
            ) : (
              <p>
                Complete set {money(p.fullSetPaise)} · Revised{" "}
                {money(p.netPaise)} · Net{" "}
                {p.reductionPaise >= 0 ? "reduction" : "increase"}{" "}
                {money(Math.abs(p.reductionPaise))}
              </p>
            )}
          </div>
        );
      })}
    </>
  );
}
function CounterDiscount({ c, groups }: { c: any; groups?: any[] }) {
  const loose = groups?.some(
    (g: any) =>
      !g.bagId && g.items?.some((i: any) => i.disposition !== "EXCLUDE"),
  );
  if (!c || !(c.value > 0) || (!c.eligible && !loose)) return null;
  return (
    <div className="note">
      <b>
        Counter discount{" "}
        {c.kind === "PERCENT" ? c.value / 100 + "%" : money(c.value)}{" "}
        {c.eligible ? "applied" : "not applied"}
      </b>
      {c.eligible ? (
        <p>
          Saved {money(c.discountPaise)} · Loose items after discount{" "}
          {money(c.netPaise)}
        </p>
      ) : (
        <p>
          {c.minimumPaise > 0
            ? "Loose items below minimum " + money(c.minimumPaise)
            : "Not applied to these items"}
        </p>
      )}
    </div>
  );
}
function CounterLookup({locationId}:{locationId:string}){
  const [result,setResult]=useState<any>();
  const {busy,run,alert}=useTask();
  return <details className="box" onToggle={e=>{if(!e.currentTarget.open)setResult(undefined)}}>
    <summary>Check stock or find a receipt</summary>
    <form onChange={()=>setResult(undefined)} onSubmit={e=>{
      e.preventDefault();
      const data=new FormData(e.currentTarget);
      const code=String(data.get("reference")).trim();
      const lookup=data.get("lookup");
      setResult(undefined);
      run(async()=>{
        if(!code)throw Error("Enter a reference");
        const data=lookup==="stock"
          ?await call("availability",{query:{skuId:code,locationId}})
          :await call(lookup==="intent"?"recovery":"invoice",{id:code});
        setResult({...data,code});
      });
    }}>
      <fieldset disabled={busy}>
        <label>Search by<select name="lookup">
          <option value="stock">Product SKU</option>
          <option value="invoice">Invoice ID</option>
          <option value="intent">Sale intent ID</option>
        </select></label>
        <label>Lookup reference<input name="reference" required maxLength={100} autoComplete="off"/></label>
        <button>Look up</button>
      </fieldset>
      {alert}
    </form>
    {result && <div role="status" className="stack">
      {result.receiptId ? <>
        <strong>Invoice {result.invoiceNumber} · {money(result.totalPaise)}</strong>
        <p>{result.paymentStatus} · {result.fulfilmentStatus} · {stamp(result.postedAt)}</p>
        <p>Pending {money(result.pendingPaise)} · Refunded {money(result.refundPaise)}</p>
        <ReceiptLink href={"/api/v1/receipts/"+encodeURIComponent(result.receiptId)+"/pdf"}>Reprint receipt</ReceiptLink>
      </> : <p>{result.code} · {result.available} free · {result.committed} reserved · {result.usable} usable · {stamp(result.asOf)}</p>}
    </div>}
  </details>
}
function Counter({ u }: { u: User }) {
  const send = useStaffCommand();
  const [term, search] = useState(""),
    [cursor,page]=useState<string|null>(null),
    [loaded, set] = useState<Product[]>(),
    [cart, update] = useState<Line[]>([]),
    [quote, price] = useState<any>(),
    [cash, tender] = useState(""),
    [method, setMethod] = useState<"CASH" | "CARD" | "SPLIT">("CASH"),
    [card, setCard] = useState(""),
    [cardRef, setCardRef] = useState(""),
    [receipt, issue] = useState<any>(),
    [pending, hold] = useState(() => getPending(u)),
    [error, fail] = useState("");
  const [separate, mode] = useState(false);
  const [bags, setBags] = useState<any[]>([]),
    [code, scan] = useState("");
  const [intent, renew] = useState(uid),
    rev = useRef(0);
  const { run, busy, alert, setError } = useTask();
  const searchRevision = useRef(0);
  useEffect(() => {
    const revision = ++searchRevision.current;
    let live = true;
    set(undefined);
    page(null);
    fail("");
    const t = setTimeout(
      () =>
        call("products", { query: { locationId: loc(u), q: term } })
          .then((x) => {
            if (live){set(x.items);page(x.nextCursor)}
          })
          .catch((e) => {
            if (live) fail(explain(e));
          }),
      180,
    );
    return () => {
      live = false;
      if (searchRevision.current === revision) searchRevision.current++;
      clearTimeout(t);
    };
  }, [term, receipt]);
  function clearPay() {
    tender("");
    setCard("");
    setCardRef("");
    setMethod("CASH");
  }
  function adjust(p: Product & { later?: boolean }, n: number) {
    price(null);
    clearPay();
    update((prev) => [
      ...prev.filter((l) => l.skuId !== p.skuId),
      ...(n > 0 ? [{ ...p, quantity: n }] : []),
    ]);
  }
  const [saved,setSaved]=useState<any[]>([]);
  const refreshCarts=async()=>setSaved((await call("heldCarts")).items);
  useEffect(()=>{refreshCarts().catch(e=>setError(explain(e)))},[u.activeShiftId,receipt]);
  function draftBody(){
    return {saleIntentId:intent,shiftId:u.activeShiftId,cartRevision:rev.current+1,
      fulfilmentMode:separate?"SEPARATE":"IMMEDIATE",
      groups:[
        ...bags.map((b,k)=>({groupId:"C"+k,bagId:b.id,items:b.items.map(
          ({skuId,quantity,disposition}:any)=>({skuId,quantity,disposition}))})),
        ...(cart.length?[{groupId:"G1",items:cart.map(({skuId,quantity,later})=>({
          skuId,quantity,disposition:later?"LATER":"HAND_OVER"}))}]:[])
      ]};
  }
  function resetDraft(){
    setBags([]);update([]);price(null);clearPay();mode(false);
    renew(uid());rev.current=0;scan("");search("");
  }
  function resume(d:any){
    update(d.groups.filter((g:any)=>!g.bagId).flatMap((g:any)=>g.items.map((i:any)=>({...i,later:i.disposition==="LATER"}))));
    setBags(d.groups.filter((g:any)=>g.bagId).map((g:any)=>({...g,id:g.bagId})));
    renew(d.id);rev.current=d.version;mode(d.fulfilmentMode==="SEPARATE");
    price(null);clearPay();scan("");search("");
  }
  function finish(r: any, key: string) {
    clearPending(u, key);
    setBags([]);
    mode(false);
    issue(r);
    hold(null);
    update([]);
    price(null);
    clearPay();
    renew(uid());
    rev.current = 0;
  }
  async function post(req: any) {
    try {
      finish(await call("checkout", req), req.key);
    } catch (e: any) {
      if (
        [
          "CARD_SLIP_USED",
          "PROOF_USED",
          "STOCK_CONFLICT",
          "BAG_CONFLICT",
          "SHORT_STOCK",
          "QUOTE_CHANGED",
          "STALE_VERSION",
          "QUOTE_EXPIRED",
          "NO_PICKUP_STAFF",
          "MODE_MISMATCH",
        ].includes(e.code)
      ) {
        clearPending(u, req.key);
        hold(null);
        renew(req.body.saleIntentId);
        rev.current = req.version;
        clearPay();
        price(null);
        if (!cart.length) update(req.lines || []);
        mode(!!req.body.reservationConfirmed);
        setBags(req.bags || []);
      }
      throw e;
    }
  }
  useEffect(() => {
    if (!pending || pending.unreadable || busy) return;
    call("command", { id: pending.key })
      .then((c) => {
        if (c.result?.receiptId && getPending(u)?.key === pending.key) finish(c.result, pending.key);
      })
      .catch((e) => setError(explain(e)));
  }, [pending]);
  if (receipt)
    return (
      <div className="box stack" role="status">
        <span className="tag">Sale receipt · {receipt.paymentStatus}</span>
        <h2>Invoice {receipt.invoiceNumber}</h2>
        <small>{receipt.invoiceId}</small>
        {receipt.fulfilmentStatus === "RESERVED" && (
          <div className="note">
            <b>Paid for separate handover</b>
            {receipt.outstandingLines?.map((x: any, k: number) => (
              <p key={k}>
                {x.skuId} · {x.ready} ready · {x.waiting} waiting for stock
              </p>
            ))}
            {receipt.proof ? (
              <p>
                Customer pickup code{" "}
                <strong data-testid="pickup-code">{receipt.proof}</strong>
              </p>
            ) : (
              <p>
                Open Paid pickups to replace a missing code if this invoice is
                still pending.
              </p>
            )}
            <small>
              Give the code privately to the customer. The handover desk
              verifies the current status. Do not collect again.
            </small>
          </div>
        )}
        <PriceChanges groups={receipt.groups} />
        <CounterDiscount c={receipt.counterDiscount} groups={receipt.groups} />
        <Lines items={receipt.groups?.flatMap((g: any) => g.items)} />
        <div className="total row">
          <b>Total {money(receipt.totalPaise)}</b>
          <b>Change {money(receipt.changePaise)}</b>
        </div>
        {receipt.tenders && (
          <div className="note">
            {receipt.tenders.map((t: any, k: number) => (
              <p key={k}>
                Paid {t.kind === "CARD" ? "Card" : "Cash"} {money(t.amountPaise)}
                {t.reference ? " · Ref " + t.reference : ""}
              </p>
            ))}
          </div>
        )}
        <ReceiptLink
          className="button"
          href={
            "/api/v1/receipts/" + encodeURIComponent(receipt.receiptId) + "/pdf"
          }
        >
          Receipt PDF
        </ReceiptLink>
        <button className="light" onClick={() => issue(null)}>
          Next sale
        </button>
      </div>
    );
  if (pending?.unreadable)
    return <p role="alert">Checkout recovery data cannot be read. Keep this device and its records intact. Ask a supervisor to reconcile the last sale before taking payment.</p>;
  if (pending)
    return (
      <div className="box stack">
        <h2>Verify checkout</h2>
        <p className="note">
          Status unknown. Do not take payment again. Retry the original command
          only.
        </p>
        {alert}
        <button
          disabled={busy}
          onClick={() =>
            run(async () => {
              const c = await call("command", { id: pending.key });
              if (c.result?.receiptId) finish(c.result, pending.key);
              else if (c.state === "NOT_SEEN" && getPending(u)?.key === pending.key)
                await post(pending);
              else throw Error("Checkout status changed. Reload and check the original receipt.");
            })
          }
        >
          Recover receipt
        </button>
      </div>
    );
  const preview =
    cart.reduce((n, l) => n + l.pricePaise * l.quantity, 0) +
    bags
      .flatMap((b) => b.items)
      .reduce(
        (n, l) =>
          n + (l.disposition === "EXCLUDE" ? 0 : l.quantity * l.pricePaise),
        0,
      );
  return (
    <fieldset disabled={busy}>
      <CounterLookup locationId={loc(u)}/>
      {!!(bags.length||cart.length)&&<div className="actions">
        <button onClick={()=>run(async()=>{
          await send("holdCart",{body:draftBody()});resetDraft();await refreshCarts();
        })}>Hold cart</button>
        <button className="light" onClick={()=>run(async()=>{
          if(!confirm("Cancel this draft?"))return;
          if(saved.some(d=>d.id===intent))
            await call("cancelCart",{id:intent,version:rev.current,body:{shiftId:u.activeShiftId}});
          resetDraft();await refreshCarts();
        })}>Cancel draft</button>
      </div>}
      {!bags.length&&!cart.length&&saved.length>0&&<div className="box stack">
        <h3>Held carts</h3>
        <small>Stock is not reserved. Review the current price and availability before taking cash.</small>
        {saved.map(d=><div className="actions" key={d.id}>
          <button onClick={()=>resume(d)}>Resume {d.groups[0].items[0].title} · {d.id.slice(0,6)}</button>
          <button className="light" onClick={()=>run(async()=>{
            if(!confirm("Cancel this held cart?"))return;
            await call("cancelCart",{id:d.id,version:d.version,body:{shiftId:u.activeShiftId}});
            await refreshCarts();
          })}>Cancel held cart</button>
        </div>)}
      </div>}
      <div className="layout">
        <div className="box stack">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                if (bags.some((b) => b.id === code))
                  throw Error("Already in this cart");
                const bag = await call("bag", { id: code });
                if (bag.used) throw Error("Bag already sold");
                setBags([
                  ...bags,
                  {
                    ...bag,
                    items: bag.items.map((l: any) => ({
                      ...l,
                      disposition: "HAND_OVER",
                    })),
                  },
                ]);
                price(null);
                clearPay();
                scan("");
              });
            }}
          >
            <Scanner label="Scan bag" onCode={scan}/>
            <label>
              Scan or type bag ID
              <input
                value={code}
                onChange={(e) => scan(e.target.value)}
                required
              />
            </label>
            <button>Add bag</button>
          </form>
          <Scanner label="Scan product" product onCode={search}/>
          <label>
            Find a product
            <input
              type="search"
              value={term}
              onChange={(e) => search(e.target.value)}
              placeholder="Title, local name, ISBN, barcode or SKU"
            />
          </label>
          {error ? (
            <p role="alert">{error}</p>
          ) : !loaded ? (
            <p>Searching…</p>
          ) : !loaded.length ? (
            <p>No matches. Try a different code.</p>
          ) : (
            <div>
              {loaded.map((p) => (
                <div key={p.skuId} className="line row">
                  <div className="grow">
                    {p.suggestion && <small>Similar title or local name · check SKU before adding<br /></small>}
                    <b>{p.title}</b>
                    <br />
                    <small>
                      {p.skuId} · {money(p.pricePaise)} · {p.available}{" "}
                      available
                    </small>
                  </div>
                  <button
                    className="soft"
                    aria-label={(p.available ? "Add " : "Backorder ") + p.skuId}
                    onClick={() => {
                      const old = cart.find((l) => l.skuId === p.skuId);
                      const later = old?.later || !p.available;
                      if (later) mode(true);
                      adjust({ ...p, later }, (old?.quantity || 0) + 1);
                    }}
                  >
                    {p.available ? "+ Add" : "Backorder"}
                  </button>
                </div>
              ))}
              {cursor&&<button className="light" onClick={()=>run(async()=>{
                const revision = searchRevision.current;
                const next=await call("products",{query:{locationId:loc(u),q:term,cursor}});
                if (revision !== searchRevision.current) return;
                set([...loaded,...next.items.filter((p:Product)=>!loaded.some(x=>x.skuId===p.skuId))]);page(next.nextCursor);
              })}>More products</button>}
            </div>
          )}
        </div>
        <div className="box stack">
          <h2>Current sale</h2>
          {!bags.length && !cart.length && (
            <p className="muted">Add a product to start.</p>
          )}
          {bags.map((b, k) => (
            <div key={b.id} className="stack line">
              <strong>
                Child {k + 1} · {b.recipeId} · {b.id}
              </strong>
              {b.items.map((i: any) => (
                <label className="actions" key={i.skuId}>
                  <input
                    type="checkbox"
                    checked={i.disposition === "HAND_OVER"}
                    onChange={() => {
                      price(null);
                      clearPay();
                      setBags(
                        bags.map((x) =>
                          x !== b
                            ? x
                            : {
                                ...x,
                                items: x.items.map((y: any) =>
                                  y !== i
                                    ? y
                                    : {
                                        ...y,
                                        disposition:
                                          i.disposition === "EXCLUDE"
                                            ? "HAND_OVER"
                                            : "EXCLUDE",
                                      },
                                ),
                              },
                        ),
                      );
                    }}
                  />
                  {i.quantity} × {i.title} ·{" "}
                  {i.disposition === "EXCLUDE"
                    ? "Return to loose bin"
                    : money(i.quantity * i.pricePaise)}
                </label>
              ))}
              <button
                className="light"
                onClick={() => {
                  price(null);
                  clearPay();
                  setBags(bags.filter((x) => x !== b));
                }}
              >
                Remove bag
              </button>
            </div>
          ))}
          {cart.map((l) => (
            <div key={l.skuId} className="line stack">
              <b>{l.title}</b>
              <label className="actions">
                <input
                  type="checkbox"
                  checked={!!l.later}
                  onChange={(e) => {
                    if (e.target.checked) mode(true);
                    adjust({ ...l, later: e.target.checked }, l.quantity);
                  }}
                />
                Allow prepaid backorder for {l.skuId}
              </label>
              <div className="row">
                <input
                  className="qty"
                  type="number"
                  aria-label={"Quantity " + l.skuId}
                  min={1}
                  value={l.quantity}
                  onChange={(e) =>
                    adjust(l, Math.max(1, Math.floor(+e.target.value)))
                  }
                />
                <b>{money(l.quantity * l.pricePaise)}</b>
                <button className="warn" onClick={() => adjust(l, 0)}>
                  Remove
                </button>
              </div>
            </div>
          ))}
          {alert}
          {!!(bags.length || cart.length) && (
            <>
              <div className="total row">
                <span>
                  {quote
                    ? "Due"
                    : bags.length
                      ? "Before discounts"
                      : "Estimate"}
                </span>
                <span className="bill">
                  {money(quote ? quote.totalPaise : preview)}
                </span>
              </div>
              <label>
                Handover method
                <select
                  value={separate ? "SEPARATE" : "IMMEDIATE"}
                  onChange={(e) => {
                    mode(e.target.value === "SEPARATE");
                    price(null);
                    clearPay();
                  }}
                >
                  <option
                    value="IMMEDIATE"
                    disabled={cart.some((l) => l.later)}
                  >
                    Give items now
                  </option>
                  <option value="SEPARATE">Reserve for another employee</option>
                </select>
              </label>
              {cart.some((l) => l.later) ? (
                <p className="note">
                  Prepaid backorder. Confirm that the customer agrees to wait
                  for unavailable copies. No delivery date is guaranteed.
                </p>
              ) : (
                separate && (
                  <p className="note">
                    Collect payment once. Keep the paid items reserved until the
                    handover desk checks the customer code.
                  </p>
                )
              )}
              {quote && <PriceChanges groups={quote.groups} />}
              {quote && <CounterDiscount c={quote.counterDiscount} groups={quote.groups} />}
              {!quote ? (
                <button
                  onClick={() =>
                    run(async () => {
                      const next=await send("quote",{body:draftBody()});
                      rev.current=next.version;price(next);
                      setSaved(list=>list.map(d=>d.id===intent?{...d,version:next.version}:d));
                    })
                  }
                >
                  Review sale
                </button>
              ) : (
                <form onKeyDown={requireExplicitAction}
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(async () => {
                      const total = quote.totalPaise;
                      let tenders: any[];
                      if (method === "CASH") {
                        const amountPaise = paise(cash);
                        if (amountPaise < total)
                          throw Error("Collect the full amount first.");
                        tenders = [{ kind: "CASH", amountPaise }];
                      } else {
                        const reference = cardRef.trim();
                        if (!/^[\w.-]{1,100}$/.test(reference)) throw Error("Enter the card reference using letters, digits, periods, underscores or hyphens.");
                        const cardPaise = paise(card);
                        if (method === "CARD") {
                          if (cardPaise !== total)
                            throw Error("Card payment must equal the total.");
                          tenders = [
                            { kind: "CARD", amountPaise: cardPaise, reference },
                          ];
                        } else {
                          if (cardPaise <= 0 || cardPaise >= total)
                            throw Error("Enter a card amount below the total.");
                          const cashPaise = paise(cash);
                          if (cashPaise + cardPaise < total)
                            throw Error("Collect the full amount first.");
                          tenders = [
                            { kind: "CASH", amountPaise: cashPaise },
                            { kind: "CARD", amountPaise: cardPaise, reference },
                          ];
                        }
                      }
                      const req = {
                        version: quote.version,
                        key: uid(),
                        body: {
                          shiftId: u.activeShiftId,
                          saleIntentId: intent,
                          quoteId: quote.quoteId,
                          ...(separate
                            ? {
                                reservationConfirmed: true,
                                ...(quote.warnings.length
                                  ? { backorderConfirmed: true }
                                  : {}),
                              }
                            : { handoverConfirmed: true }),
                          tenders,
                        },
                        lines: cart,
                        bags,
                      };
                      if (tenders.some(t => t.amountPaise <= 0 || t.amountPaise > 1e12)) throw Error("Enter a positive payment within the supported amount.");
                      const reserve = () => {
                        if (getPending(u)) throw Error("Another checkout is unresolved. Recover it before taking payment.");
                        localStorage.setItem(pendingKey(u), JSON.stringify(req));
                      };
                      if (navigator.locks) await navigator.locks.request(pendingKey(u), reserve);
                      else reserve();
                      hold(req);
                      await post(req);
                    });
                  }}
                >
                  {quote.warnings.map((w: string, i: number) => (
                    <p className="note" key={i}>
                      {w}
                    </p>
                  ))}
                  {!!quote.warnings.length && (
                    <label className="actions">
                      <input type="checkbox" required />
                      Customer accepts prepaid backorder and uncertain arrival
                    </label>
                  )}
                  <small>Quote expires {stamp(quote.expiresAt)}</small>
                  <label>
                    Payment method
                    <select
                      value={method}
                      onChange={(e) =>
                        setMethod(e.target.value as "CASH" | "CARD" | "SPLIT")
                      }
                    >
                      <option value="CASH">Cash</option>
                      <option value="CARD">Card</option>
                      <option value="SPLIT">Split cash and card</option>
                    </select>
                  </label>
                  {method !== "CASH" && (
                    <>
                      <Amount label="Card amount" value={card} set={setCard} />
                      <label>
                        Card reference
                        <input
                          value={cardRef}
                          onChange={(e) => setCardRef(e.target.value)}
                          required
                          maxLength={100}
                        />
                      </label>
                    </>
                  )}
                  {method !== "CARD" && (
                    <Amount label="Cash received" value={cash} set={tender} />
                  )}
                  {method !== "CARD" &&
                    (() => {
                      let paid = 0,
                        valid = true;
                      try {
                        paid = paise(cash);
                        if (method === "SPLIT") {
                          const cardPaise = paise(card);
                          valid = cardPaise > 0 && cardPaise < quote.totalPaise;
                          paid += cardPaise;
                        }
                      } catch {
                        return null;
                      }
                      return valid && paid > quote.totalPaise ? (
                        <strong>
                          Return {money(paid - quote.totalPaise)} change
                        </strong>
                      ) : null;
                    })()}
                  <label className="actions">
                    <input key={JSON.stringify([method,card,cardRef,cash])} type="checkbox" required />
                    {method === "CASH"
                      ? quote.warnings.length
                        ? "I confirm cash received and available items set aside"
                        : separate
                          ? "I confirm cash received and items set aside"
                          : "I confirm cash and handover"
                      : quote.warnings.length
                        ? "I confirm payment and available items set aside"
                        : separate
                          ? "I confirm payment and items set aside"
                          : "I confirm payment and handover"}
                  </label>
                  <button>
                    {quote.warnings.length
                      ? "Collect and record backorder"
                      : separate
                        ? "Collect and reserve"
                        : "Complete sale"}
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </fieldset>
  );
}
function Queue({ u }: { u: User }) {
  const send = useStaffCommand();
  const [board, set] = useState<{
      items: any[]; ready: number; matched: number; grades: string[]; nextCursor: string | null;
    }>(),
    [grade, chooseGrade] = useState(""),
    [q, search] = useState(""),
    [scope, filter] = useState("ready"),
    [page, go] = useState(1),
    [error, fail] = useState(""),
    [result, done] = useState("");
  const items = board?.items;
  const { run, busy, alert, lock } = useTask();
  const seq = useRef(0);
  const inFlight=useRef(0);
  const load = async () => {
    const n = ++seq.current;
    inFlight.current=n;
    try {
      const data = await call("queue", {
        id: loc(u), query: { scope, grade, q, page: String(page) },
      });
      if (n === seq.current) {
        if (page > 1 && !data.items.length) go(1);
        else set(data);
        fail("");
      }
    } catch (e) {
      if (n === seq.current) { set(undefined); fail(explain(e)); }
    } finally {
      if(inFlight.current===n)inFlight.current=0;
    }
  };
  useEffect(() => {
    set(undefined);
    const pending = setTimeout(load, q ? 250 : 0);
    // The reviewer queue has a three-second visibility target. Keep slower
    // browsing intervals for history and skip overlapping background reads.
    const refresh=()=>{
      if(!inFlight.current && !lock.current && !document.hidden)void load();
    };
    const t=setInterval(refresh,u.role==="REVIEWER" && scope==="ready"?2000:4000);
    document.addEventListener("visibilitychange",refresh);
    return () => {
      document.removeEventListener("visibilitychange",refresh);
      seq.current++;
      clearTimeout(pending);
      clearInterval(t);
    };
  }, [scope, grade, q, page, u.role]);
  return (
    <fieldset disabled={busy}>
      <div className="row">
        <h2>Pickup queue</h2>
        <button className="light" onClick={() => run(load)}>Refresh queue</button>
      </div>
      <div className="actions">
        <label>
          Orders to show
          <select value={scope} onChange={e => { filter(e.target.value); go(1); }}>
            <option value="ready">Ready for my desk</option>
            <option value="all">All open orders</option>
          </select>
        </label>
        <label>
          Class
          <select value={grade} onChange={e => { chooseGrade(e.target.value); go(1); }}>
            <option value="">All classes</option>
            {[...new Set([grade, ...(board?.grades ?? [])])].filter(Boolean)
              .sort((a,b) => a.localeCompare(b, "en-IN", {numeric:true}))
              .map(g => <option value={g} key={g}>{g}</option>)}
          </select>
        </label>
        <label>
          Reference, language, section or year
          <input type="search" maxLength={100} placeholder="Try the last 8 characters"
            value={q} onChange={e => { search(e.target.value); go(1); }} />
        </label>
      </div>
      {board && (
        <div className="row">
          <p role="status">{board.ready} ready for you · {board.matched} open · Page {page}</p>
          <div className="actions">
            {page > 1 && <button className="light" onClick={() => go(page - 1)}>Previous page</button>}
            {board.nextCursor && <button className="light" onClick={() => go(page + 1)}>Next page</button>}
          </div>
        </div>
      )}
      {u.role==="CASHIER" && <GuestCashHistory/>}
      {alert}
      {error && (
        <p role="alert" className="error">
          Last update failed. {error}
        </p>
      )}
      {result && (
        <p role="status" className="status">
          {result}
        </p>
      )}
      {!items
        ? (error ? null : "Loading…")
        : !items.length
          ? board?.matched && scope === "ready"
            ? <button className="light" onClick={() => filter("all")}>View waiting orders</button>
            : q || grade ? "No matching orders" : "No outstanding orders"
          : items.map((o) => {
              function act(op: Operation, body: any = {}) {
                run(async () => {
                  done("");
                  try {
                    const x = await send(op, {
                      id: o.id,
                      body,
                      version: o.version,
                    });
                    done(
                      o.id +
                        " · " +
                        x.state +
                        (op === "cash"
                          ? " · Receipt " + x.receiptId + " · Return " + money(x.changePaise)
                          : op === "handover" && x.invoiceNumber
                          ? " · Invoice #" + x.invoiceNumber
                          : op==="payGuestRefund" ? " · Refund posted "+money(body.amountPaise)+" · "+body.reference : ""),
                    );
                  } finally {
                    await load();
                  }
                });
              }
              return (
                <div key={o.id + o.version + o.action} className="box stack">
                  <div className="row">
                    <strong>{o.id}</strong>
                    <span className="status">{o.state}</span>
                  </div>
                  <small>
                    Placed {stamp(o.createdAt)}{" "}
                    {o.expiresAt ? "· Deadline " + stamp(o.expiresAt) : ""}
                  </small>
                  <h3>
                    {["Class " + o.classLabel, o.language2, o.language3]
                      .filter(Boolean)
                      .join(" · ")}
                  </h3>
                  {o.recipeVersion && (
                    <small>{[o.academicYear, o.section && "Section " + o.section,
                      o.kind, "v" + o.recipeVersion].filter(Boolean).join(" · ")}</small>
                  )}
                  {o.listReplaced && (
                    <p className="note">
                      {["SUBMITTED", "IN_REVIEW", "REVISION_REQUIRED"].includes(o.state)
                        ? "List replaced. The family must choose the updated booklist and submit a new quote."
                        : "Newer list available. Confirm the reserved editions shown on this order."}
                    </p>
                  )}
                  {!!o.exclude?.length && (
                    <p className="note">
                      Omit {o.exclude.map((sku: string) => {
                        const line = o.omittedItems?.find((i: any) => i.skuId === sku);
                        return line ? line.quantity + " × " + line.title + " (" + sku + ")" : sku;
                      }).join(", ")}
                    </p>
                  )}
                  {o.childGroups?.map((x:any,i:number)=><p key={i}>Child {i+1} · {x.classLabel} · {x.recipeId} · {money(x.totalPaise)}
                    {o.refundedChildren?.includes(i+1) ? " · Refunded" : o.collectedChildren?.includes(i+1) ? " · Collected" : ""}
                  </p>)}
                  <Lines items={o.items ? remainingItems(o) : []} />
                  {o.exception && <div className="stack">
                    <strong>Pickup paused · {o.exception.state} · {money(o.exception.amountPaise)}</strong>
                    <p>{o.exception.childNumber?"Child "+o.exception.childNumber:o.exception.skuIds?.join(", ")??"All outstanding items"}</p>
                    <p>{o.exception.reason} · Receipt {o.receiptId}</p>
                    {u.role==="REVIEWER" && o.exception.state==="REVIEW" && [true,false].map(approve=>
                      <button key={String(approve)} onClick={()=>{
                        const reason=prompt("Record your review of the original receipt and outstanding items");
                        if(reason)act("decideGuestRefund",{approve,reason});
                      }}>{approve?"Authorize cash refund":"Decline refund"}</button>)}
                    {!o.accessHold && u.role==="CASHIER" && o.exception.state==="AUTHORIZED" && !o.refundCodeReady && <p>Ask the guest to generate a fresh refund code. Wait for the verification form before paying.</p>}
                    {!o.accessHold && u.role==="CASHIER" && o.exception.state==="AUTHORIZED" && o.refundCodeReady && <form onChange={resetVerification} onKeyDown={requireExplicitAction} onSubmit={e=>{
                      e.preventDefault();act("payGuestRefund",{recipientCode:new FormData(e.currentTarget).get("recipientCode"),reference:new FormData(e.currentTarget).get("reference"),amountPaise:o.exception.amountPaise,verified:true});
                    }}>
                      <p>Post once before paying. If the response is lost, check Guest cash history before handing over money.</p>
                      <label>Guest refund code<input name="recipientCode" autoComplete="off" maxLength={12} pattern="[A-Fa-f0-9]{12}" required/></label>
                      <label>Disbursement reference<input name="reference" required/></label>
                      <label><input type="checkbox" required/>Receipt and recipient verified</label>
                      <button>Record cash refund {money(o.exception.amountPaise)}</button>
                    </form>}
                  </div>}
                  {o.paymentReview&&<strong>Digital payment under review. Do not collect cash or release goods.</strong>}
                  {o.state==="IN_REVIEW"&&<p>{o.claimedByMe?"Your claim":"Claimed by another reviewer"} · {o.remainingSeconds} seconds remaining</p>}
                  {u.role === "REVIEWER" &&
                    (o.action === "CLAIM" ? (
                      <button onClick={() => act("claim")}>Claim</button>
                    ) : (
                      o.state === "IN_REVIEW" && o.action === "REVIEW" && (
                        <div className="actions">
                          {o.childGroups?.map((child:any,k:number)=><details key={k}>
                            <summary>Revise child {k+1}</summary>
                            <form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);act("revise",{childNumber:k+1,remove:f.getAll("remove"),reason:f.get("reason")})}}>
                              {child.items.map((i:any)=><label key={i.skuId}><input type="checkbox" name="remove" value={i.skuId}/>Remove {i.title}</label>)}
                              <label>Reason visible to family<input name="reason" required minLength={3}/></label>
                              <button>Send revised family quote</button>
                            </form></details>)}
                          {!o.childGroups && <details>
                            <summary>Propose changes</summary>
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                const f = new FormData(e.currentTarget);
                                act("revise", {
                                  remove: f.getAll("remove"),
                                  reason: f.get("reason"),
                                });
                              }}
                            >
                              <p>
                                Tick unavailable titles. Leave unchecked to
                                refresh changed prices. The family must accept a
                                new quote.
                              </p>
                              {o.items.map((i: any) => (
                                <label key={i.skuId}>
                                  <input
                                    type="checkbox"
                                    name="remove"
                                    value={i.skuId}
                                  />
                                  Remove {i.title}
                                </label>
                              ))}
                              <label>
                                Reason visible to family
                                <input required minLength={3} name="reason" />
                              </label>
                              <button>Send for consent</button>
                            </form>
                          </details>}
                          {o.childGroups&&<details>
                            <summary>Combine sealed and loose sets</summary>
                            <form onSubmit={e=>{e.preventDefault();const childBags=new FormData(e.currentTarget).getAll("childBag").map(x=>String(x).trim()||null);act("approve",childBags.some(Boolean)?{childBags}:{})}}>
                              {o.childGroups.map((_:any,k:number)=><label key={k}>Child {k+1} · bag ID or blank for loose<input name="childBag" autoComplete="off"/></label>)}
                              <button>Approve family allocation</button>
                            </form></details>}
                          <button onClick={()=>{
                            const ids=prompt("Enter one sealed bag ID per child in order, separated by commas");
                            if(ids)act("approve",{bagIds:ids.split(",").map(x=>x.trim())});
                          }}>Approve with sealed bags</button>
                          <button onClick={() => act("approve")}>
                            Approve and hold
                          </button>
                          <button
                            className="warn"
                            onClick={() => {
                              const reason = prompt("Reason for rejection");
                              if (reason) act("reject", { reason });
                            }}
                          >
                            Reject
                          </button>
                        </div>
                      )
                    ))}
                  {u.role === "CASHIER" &&
                    o.state === "APPROVED" && !o.paymentReview && o.remainingSeconds>0 &&
                    (o.cashDue ? (
                      <form onKeyDown={requireExplicitAction}
                        onSubmit={(e) => {
                          e.preventDefault();
                          try {
                            act("cash", { amountPaise: paise(String(new FormData(e.currentTarget).get("paid"))) });
                          } catch (error) {
                            run(async () => { throw error; });
                          }
                        }}
                      >
                        <b>Due {money(o.totalPaise)}</b>
                        <label>
                          Cash received (₹)
                          <input
                            name="paid"
                            type="number"
                            min={o.totalPaise / 100}
                            step=".01"
                            required
                          />
                        </label>
                        <button>Confirm cash</button>
                      </form>
                    ) : (
                      <p>{o.cashDue ? "Hold expired. Do not take payment." : "Waiting for customer to select cash."}</p>
                    ))}
                  {o.accessHold && <strong>Pickup paused for guest access verification</strong>}
                  {o.dispute && <div className="stack">
                    <strong>Pickup paused · {o.dispute.category} dispute</strong>
                    <p>Case {o.dispute.id} · Receipt {o.receiptId}</p>
                    {u.role==="REVIEWER" && <form onChange={resetVerification} onKeyDown={requireExplicitAction} onSubmit={e=>{
                      e.preventDefault();
                      const f=new FormData(e.currentTarget);
                      act("resumeGuestOrder",{caseId:o.dispute.id,verified:true,evidence:f.get("evidence"),reason:f.get("reason")});
                    }}>
                      <label>Dispute evidence reference<input name="evidence" maxLength={100} required/></label>
                      <label>Resolution findings<input name="reason" minLength={3} maxLength={300} required/></label>
                      <label><input type="checkbox" required/>I verified the receipt, collection history and resolution with the family. Pickup can safely resume.</label>
                      <button>Resolve and resume pickup</button>
                    </form>}
                  </div>}
                  {!o.dispute && !o.accessHold && !o.exception && u.role === "PACKER" &&
                    ["FUNDED", "PART_RELEASED"].includes(o.state) &&
                    (!o.packed ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          act("pack", {
                            books: true,
                            notebooks: true,
                            stationery: true,
                          });
                        }}
                      >
                        {["Books", "Notebooks", "Stationery"].map((t) => (
                          <label className="actions" key={t}>
                            <input type="checkbox" required />
                            {t} checked or absent
                          </label>
                        ))}
                        <button>Confirm packing</button>
                      </form>
                    ) : (
                      <FamilyRelease
                        groups={familyGroups(o)}
                        release={(body) => act("handover", body)}
                        warn={done}
                      />
                    ))}
                </div>
              );
            })}
    </fieldset>
  );
}
const lists: Record<string, Operation> = {
  Finance: "report",
  Restock: "restock",
  Economics: "economics",
  Approvals: "requests",
  Audit: "audit",
};
const forms: Record<string, [Operation, string[]]> = {
  Receive: ["receive", ["skuId", "quantity", "reference"]],
  Seal: ["seal", ["recipeId", "bagId"]],
  Return: ["refund", ["invoiceId", "skuId", "quantity", "reason"]],
};
function RecordFields({ row }: { row: any }) {
  return (
    <div>
      {Object.entries(row).map(([k, v]) => (
        <div className="row line" key={k}>
          <small>{k.replace(/[A-Z]/g, " $&").replaceAll("_", " ")}</small>
          <strong>
            {v == null
              ? "Unknown"
              : k.endsWith("Paise") ||
                  [
                    "sales",
                    "cost",
                    "contribution",
                    "commission",
                    "expense",
                    "amount",
                    "shortage",
                    "counted",
                  ].includes(k)
                ? money(Number(v))
                : typeof v === "object"
                  ? JSON.stringify(v)
                  : String(v)}
          </strong>
        </div>
      ))}
    </div>
  );
}
function Tools({ view,u,navigate }: { view: string;u:User;navigate:(name:string)=>void }) {
  const send = useStaffCommand();
  const [eligibility,previewReturn]=useState<any>();
  const role=u.role, source=role==="WAREHOUSE"&&loc(u)==="warehouse";
  const [data, set] = useState<any>(),
    { run, busy, alert } = useTask();
  async function load() {
    try { set(await call(lists[view])); }
    catch (error) { set(undefined); throw error; }
  }
  useEffect(() => {
    if (lists[view]) run(load);
  }, []);
  if (forms[view]) {
    const [op, fields] = forms[view];
    return (
      <>
      <form onKeyDown={requireExplicitAction}
        className="box"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const body: any = Object.fromEntries(new FormData(form));
          if (body.quantity) body.quantity = +body.quantity;
          previewReturn(undefined);
          if(op==="refund")for(const name of ["receiptId","replacementSkuId"])if(!body[name])delete body[name];
          run(async () => {
            set(null);
            set(await send(op, { body }));
            form.reset();
          });
        }}
      >
        <h2>{view}</h2>
        {fields.map((f) => (
          <label key={f}>
            {f.replace(/[A-Z]/g, " $&")}
            <input onChange={()=>{if(f==="invoiceId")previewReturn(undefined)}} name={f} type={f==="quantity"?"number":"text"} min={1} required/>
          </label>
        ))}
        {alert}
        {op==="refund"&&<>
          <p>Verify the original sale at this location. Check the receipt and keep returned books in inspection. An administrator must approve before payout. Returns expire after 15 minutes and exchanges after 5 minutes.</p>
          <label>Original receipt ID for guest orders and sales by another cashier<input name="receiptId" onChange={()=>previewReturn(undefined)}/></label>
          <button type="button" disabled={busy} onClick={e=>{
            const form=e.currentTarget.form!,f=new FormData(form);
            const body={invoiceId:f.get("invoiceId"),receiptId:f.get("receiptId")};
            previewReturn(undefined);
            run(async()=>{
              const result=await call("returnEligibility",{body});
              const current=new FormData(form);
              if(current.get("invoiceId")===body.invoiceId&&current.get("receiptId")===body.receiptId)previewReturn(result)
            });
          }}>Check receipt and eligible items</button>
          {eligibility&&<section className="box">
            <p>Sold {new Date(eligibility.postedAt).toLocaleString()} · {eligibility.originalCashier?"Your sale":"Another cashier at this location"}</p>
            {eligibility.window&&<p>Policy {eligibility.window.policy} · Through {eligibility.window.deadline} IST · {eligibility.window.late?(eligibility.window.mode==="BLOCK"?"Window closed":"Late return requires a waiver"):"Within return window"}</p>}
            {eligibility.originalCardPaise>0&&<p role="status">Original card payment {money(eligibility.originalCardPaise)}. Any cash payout needs a verified exception. Check the terminal before requesting a return.</p>}
            {eligibility.items.map((x:any)=><p key={x.skuId}>{x.skuId} · Issued {x.issued} · Returned {x.returned} · Remaining value {money(x.remainingPaise)}{" "}
              {x.pending?"Under review":x.issued>x.returned?<button type="button" onClick={e=>{
                const fields=e.currentTarget.form!.elements;
                (fields.namedItem("skuId") as HTMLInputElement).value=x.skuId;
                (fields.namedItem("quantity") as HTMLInputElement).value="1";
              }}>Select {x.skuId}</button>:"Fully returned"}</p>)}</section>}
          <label>Replacement SKU for an exchange (same quantity)<input name="replacementSkuId"/></label>
        </>}
        <button disabled={busy}>
          {op === "refund"
            ? "Request approval"
            : "Confirm " + view.toLowerCase()}
        </button>
        {data && (
          <div role="status">
            <b>Recorded</b>
            <RecordFields row={data} />
          </div>
        )}
      </form>
      {op==="refund"&&<><ReturnHistory/><ExchangeQueue/></>}
      </>
    );
  }
  const { items, nextCursor, requestId, serverTime, ...summary } = data || {};
  return (
    <fieldset disabled={busy}>
      <div className="row">
        <h2>{view}</h2>
        <button className="soft" onClick={() => run(load)}>
          Refresh
        </button>
        {view === "Finance" && (
          <PrintLink className="button" href="/api/v1/reports/shift-control.xlsx">
            Download Excel
          </PrintLink>
        )}
      </div>
      {alert}
      {view==="Finance"&&role==="ADMIN"&&<SchoolRegister/>}
      {view==="Economics"&&role==="ADMIN"&&<Attribution user={u.userId} refresh={load} results={items}/>}
            {data && view === "Finance" && <FinanceOverview report={data} navigate={navigate}/>}
      {data && view !== "Finance" && !!Object.keys(summary).length && (
        <div className="box">
          <RecordFields row={summary} />
        </div>
      )}
      {view === "Restock" && (
        <><p className="note">Draft quantities do not reserve stock. Review existing supply before conversion.</p>{(role==="ADMIN"||source)&&<Requisitions user={u.userId} source={source} reload={load}/>}{["ADMIN","MANAGER"].includes(role)&&<Forecast/>}</>
      )}
      {view==="Approvals"&&<><GuestCashHistory/><ReturnHistory adminUser={u.userId}/></>}
      {["Finance","Economics"].includes(view) ? null : items?.length === 0
        ? "No records"
        : items?.map((r: any, i: number) => (
            <div key={r.id??i} className="box stack">
              <RecordFields row={r} />
              {view==="Restock"&&["ADMIN","MANAGER"].includes(role)&&<Planning id={r.id} admin={role==="ADMIN"} reload={load}/>}
              {view==="Approvals"&&<button className="soft" onClick={()=>{const reason=prompt("Reason for declining this return");if(reason)run(async()=>{await send("declineReturn",{id:r.id,version:r.version,body:{reason}});await load()})}}>Decline return</button>}
              {view === "Approvals" && (
                <button
                  onClick={() =>
                    run(async () => {
                      if (confirm("Confirm this exact revision?")) {
                        let body:any={};
                        if(r.late){const waiver=prompt("Record independent grounds to accept a late return under "+r.policy+" (deadline "+r.deadline+")")?.trim();if(!waiver)return;body.waiver=waiver}
                        if(r.originalCardPaise>0 && (!r.replacement||r.differencePaise<0)){
                          if(!confirm("Original card payment "+money(r.originalCardPaise)+". Have you independently verified no terminal refund or chargeback exists and cash is authorized?"))return;
                          const reference=prompt("Independent cash exception reference (not the original card slip)")?.trim();
                          if(!reference)return;
                          const reason=prompt("Why is a cash payout necessary?")?.trim();
                          if(!reason)return;
                          body.cardException={reference,reason,noCardRefund:true};
                        }
                        await send(
                          "authorize",
                          { id: r.id, version: r.version, body },
                        );
                        await load();
                      }
                    })
                  }
                >
                  {r.replacement?"Authorize exchange":"Approve return"}
                </button>
              )}
            </div>
          ))}
    </fieldset>
  );
}

function Trade({ user }: { user: string }) {
  const send = useStaffCommand();
  const [quotation,quoteMode]=useState(false),[sequence,refreshQuotes]=useState(0);
  const [party,choose]=useState("");
  const [rows, setRows]=useState([0]);
  const nextRow=useRef(1);
  const [data, set] = useState<any>(),
    { run, alert, busy } = useTask();
  const generation = useRef(0);
  const [blocked, block] = useState(false);
  const load = async () => {
    const request = ++generation.current;
    block(true);
    const next = await call("tradeList");
    if (request === generation.current) {
      set(next);
      block(false);
    }
  };
  useEffect(() => {
    run(load);
  }, []);
  const confirmPosting = (
    op: "tradeConfirm" | "verifyCollection",
    id: string,
    version: number,
  ) =>
    run(async () => {
      if (
        confirm(
          "Have you independently verified the evidence and amount? This posts to the ledger.",
        )
      ) {
        await send(op, { id, version });
        await load();
      }
    });
  return (
    <fieldset className="stack" disabled={busy}>
      <div className="row">
        <h2>Trade and custody</h2>
        <button onClick={() => run(load)}>Refresh</button>
      </div>
      {alert}
      {blocked && !busy && <p role="status">Trade balances unavailable. Refresh before continuing.</p>}
      <fieldset className="stack" disabled={blocked}>
      {data&&<><label>Credit account<select value={party} onChange={e=>choose(e.target.value)}><option value="">All accounts</option>
        {Array.from(new Set<string>(data.items.map((x:any)=>x.debtor))).sort().map(id=><option key={id}>{id}</option>)}
      </select></label>
      {party&&<p>Posted debt {money(data.items.filter((x:any)=>x.debtor===party&&x.confirmed_by).reduce((sum:number,x:any)=>sum+Number(x.outstanding),0))} · Overdue {money(data.items.filter((x:any)=>x.debtor===party&&x.overdue_days>0).reduce((sum:number,x:any)=>sum+Number(x.outstanding),0))}</p>}</>}
      <Finance user={user} />
      <RouteChecks user={user} refresh={load}/>
      <RouteAgreements user={user} refresh={load}/>
      <CollectionHistory user={user} party={party} refresh={load}/>
      {data&&<Settlements user={user} invoices={data.items} reload={load}/>}
      <WorkOrders user={user} reload={load} revision={sequence}/>
      <details className="box">
        <summary>Record delivered order</summary>
        <form onKeyDown={requireExplicitAction}
          onSubmit={(e) => {
            e.preventDefault();
            const f = e.currentTarget;
            run(async () => {
              const body: any = Object.fromEntries(new FormData(f));
              if(!body.stockFrom)delete body.stockFrom;
              body.lines=rows.map(i=>{
                const line={skuId:body["sku"+i].trim(),quantity:Number(body["qty"+i]),unitPaise:paise(body["price"+i]),costPaise:paise(body["cost"+i])};
                for(const prefix of ["sku","qty","price","cost"])delete body[prefix+i];
                return line;
              });
              if(quotation){
                body.expires=new Date(body.expires+"+05:30").toISOString();
                await send("quoteCredit",{body});
                refreshQuotes(n=>n+1);quoteMode(false);
              }else await send("tradeDraft", { body });
              setRows([0]);choose("");
              f.reset();
              await load();
            });
          }}
        >
          <p>
            Up to 100 distinct titles · Independent approval required. Direct publisher
            supply never enters shop stock.
          </p>
          <label>
            <input type="checkbox" checked={quotation} onChange={e=>quoteMode(e.target.checked)}/> Prepare quotation before delivery
          </label>
          {quotation&&<>
            <label>Quote valid until (IST)<input type="datetime-local" required name="expires"/></label>
            <label>Commercial terms<input name="reason" minLength={3} required/></label>
            <small>Quotation approval does not reserve copies or grant credit.</small>
          </>}
          <label>
            Channel
            <select name="channel">
              <option>ROUTED</option>
              <option>SCHOOL</option>
              <option>WHOLESALE</option>
            </select>
          </label>
          <label>Routed fulfilment
            <select name="stockFrom"><option value="">Default · publisher direct for routed sales</option><option value="warehouse">Issue warehouse stock</option><option value="shop">Issue shop stock</option></select>
          </label>
          {Object.entries({
            debtor: "Debtor ID",
            reference: quotation?"Quotation reference":"Invoice reference",
            ...(quotation?{}:{proof: "Delivery evidence ID"}),
            authority: "Collection authority ID or NONE",
            dueDate: "Due date",
          }).map(([k, title]) => (
            <label key={k}>
              {title}
              <input
                required
                type={k === "dueDate" ? "date" : "text"}
                name={k}
              />
            </label>
          ))}
          {rows.map((i,n)=><fieldset key={i} className="box stack">
            <legend>Title {n+1}</legend>
            <label>SKU<input required name={"sku"+i}/></label>
            <label>Units<input type="number" min="1" max="100000" required name={"qty"+i}/></label>
            <label>Sale per unit (₹)<input required inputMode="decimal" name={"price"+i}/></label>
            <label>Cost per unit (₹)<input required inputMode="decimal" name={"cost"+i}/></label>
            {rows.length>1&&<button type="button" className="light" onClick={()=>setRows(rows.filter(x=>x!==i))}>Remove title {n+1}</button>}
          </fieldset>)}
          <button type="button" className="soft" disabled={rows.length>=100} onClick={()=>setRows([...rows,nextRow.current++])}>Add credit title</button>
          <button>{quotation?"Submit credit quotation":"Submit for review"}</button>
        </form>
      </details>
      {data?.pending.filter((c:any)=>!party||data.items.some((x:any)=>x.id===c.trade_id&&x.debtor===party)).map((c: any) => (
        <div className="box" key={c.id}>
          <h3>
            {c.kind} · {money(Number(c.amount))}
          </h3>
          <RecordFields row={c} />
          {c.creator !== user && (
            <button onClick={() => confirmPosting("verifyCollection", c.id, 1)}>
              Verify settlement
            </button>
          )}
        </div>
      ))}
      {data?.items.length === 0 && <p>No trade documents.</p>}
      {data?.items.filter((x:any)=>!party||x.debtor===party).map((x: any) => (
        <div className="box stack" key={x.id}>
          <h3>
            {x.debtor} · {x.reference}
          </h3>
          <p>
            {x.channel} {x.channel==="ROUTED"&&" · "+(x.stock_from??"Publisher direct")} · {x.quantity} units · Delivery {x.proof} ·
            Authority {x.authority}
          </p>
          <p>
            {x.lines.map((l:any)=><span className="line" style={{display:"block"}} key={l.skuId}>{l.skuId} · {l.quantity} × {money(l.unitPaise)} · Cost per unit {money(l.costPaise)} · Line {money(l.quantity*l.unitPaise)}</span>)}
            Invoice {money(Number(x.invoice))} · Cost {money(Number(x.cost))} ·
            Due {String(x.due_date).slice(0, 10)} {x.overdue_days>0&&<strong> · {x.overdue_days} days overdue</strong>}
          </p>
          {!x.confirmed_by ? (
            x.created_by === user ? (
              <p>Awaiting independent approval</p>
            ) : (
              <button
                onClick={() => confirmPosting("tradeConfirm", x.id, x.version)}
              >
                Approve delivery and post
              </button>
            )
          ) : (
            <>
              <p>
                Outstanding {money(Number(x.outstanding))} · Custody{" "}
                {money(Number(x.custody))} · Remitted{" "}
                {money(Number(x.remitted))} · Publisher set-off {money(Number(x.offset_amount))}
              </p>
              {x.channel==="ROUTED"&&!x.dispute&&<details><summary>Open settlement dispute</summary><form onKeyDown={requireExplicitAction} key={x.version} className="row" onSubmit={e=>{e.preventDefault();const body=Object.fromEntries(new FormData(e.currentTarget));run(async()=>{await send("disputeRoute",{body,id:x.id,version:x.version});await load();});}}><label>Case reference<input required name="reference"/></label><label>Dispute reason<input required minLength={3} name="reason"/></label><label>Dispute proof<input required name="proof"/></label><button>Hold settlements</button></form></details>}
              {x.channel==="ROUTED"&&<p>{x.terms?x.terms.reference+" · "+x.terms.representative+" · "+(!x.terms.valid?"Expired":x.terms.methods.join(", ")||"Suspended"):"Agent collection requires approved terms."}</p>}
              {x.dispute?<p>Settlement held · {x.dispute}. Review under Collection history and reversals.</p>:x.channel==="ROUTED"&&x.authority!=="NONE"&&(!x.terms?.valid||!x.terms.methods.some((m:string)=>m!=="SETOFF"||!x.stock_from))?null:<details>
                <summary>Report settlement</summary>
                <SettlementForm key={JSON.stringify([x.id,x.version,x.terms?.reference])} x={x} load={load} run={run}/>
              </details>}
            </>
          )}
        </div>
      ))}
      </fieldset>
    </fieldset>
  );
}
