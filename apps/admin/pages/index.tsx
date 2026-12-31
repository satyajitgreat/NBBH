import { requireExplicitAction, resetVerification } from "../explicitAction";
import { useDeskPosting } from "../useDeskPosting";
import { LookupPanel } from "../LookupPanel";
import { useFamilyCashRecovery, type FamilyCashAction } from "../FamilyCashRecovery";
import {PrintLink} from "../PrintLanguage";
import {RouteAgreements,SettlementForm} from "../RouteAgreements";
import {RouteChecks} from "../RouteChecks";
import {CollectionHistory} from "../CollectionHistory";
import {Attribution} from "../Attribution";
import {SchoolRegister} from "../SchoolRegister";
import {Custody,Count} from "../Custody";
import {canSettleCash, cashGuidance, cashReview, countableCash, countTotal, type Piece} from "../../../packages/cash";
import {CheckPayee} from "../Payee";
import {TaskGuide} from "../../../packages/ui/TaskGuide";
import {GuestCashHistory} from "../GuestCashHistory";
import {DirectEntry} from "../DirectEntry";
import {ReturnApprovals} from "../ReturnApprovals";
import {Controls} from "../Controls";
import { FinanceOverview } from "../FinanceOverview";
import { Settlements } from "../Settlements";
import { WorkOrders } from "../WorkOrders";
import { useTradeRegister } from "../TradeQueue";
import { Requisitions } from "../Requisitions";
import { Planning, Forecast } from "../Planning";
import { Scanner } from "../Scanner";
import { Packing } from "../Packing";
import { Curriculum } from "../Curriculum";
import { SchoolSetup } from "../SchoolSetup";
import { FamilyShop } from "../FamilyShop";
import { FamilyReplay } from "../FamilyJourney";
import { StudySources } from "../StudySources";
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
import { useHandoverRecovery, type ReleaseAction } from "../HandoverRecovery";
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
import React, { useCallback, useEffect, useState, useRef } from "react";
import type { Operation } from "../../../packages/api-client";
import { call as browserCall } from "../../../packages/api-client/browser";
import { checkTender, checkoutLookup, checkoutPrices, checkoutRejected, claimCheckout, clearCheckout, matchesCheckoutReceipt, matchesCounterQuote, readPending, stillPending, type PendingCheckout } from "../pendingCheckout";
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
const getPending = (u: User) => readPending(pendingKey(u));
const staffScope = (u: User) =>
  JSON.stringify([u.userId, u.role, u.deviceId, u.locations]);
export default function Staff() {
  const [u, user] = useState<User | null>(),
    { run, alert, busy } = useTask();
  const check = useRef(0);
  // An old shift refresh or visibility check must never replace a newer
  // session, even if the next operator has the same staff ID.
  const refresh = useCallback(async () => {
    const request = ++check.current;
    try {
      const next: User = await browserCall("me");
      if (request !== check.current) return;
      user((current) => {
        if (current !== u) return current;
        if (current && staffScope(current) === staffScope(next) &&
            current.activeShiftId === next.activeShiftId) return current;
        return next;
      });
    } catch (error) {
      if (request !== check.current) return;
      user((current) => current === u ? null : current);
      throw error;
    }
  }, [u]);
  useEffect(() => {
    const ac = new AbortController();
    browserCall("me", { signal: ac.signal })
      .then((current) => { if (!ac.signal.aborted) user(current); })
      .catch(() => { if (!ac.signal.aborted) user(null); });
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
      ac.abort();
      window.removeEventListener("storage",changed);
      window.removeEventListener("pagehide",hide);
      window.removeEventListener("pageshow", reset);
    };
  }, []);
  useEffect(() => {
    if (!u || busy) return;
    const verify = () => {
      // The refresh already clears the desk if the current check fails.
      if (!document.hidden) void refresh().catch(() => {});
    };
    const t = setInterval(verify, 30000);
    document.addEventListener("visibilitychange", verify);
    return () => {
      ++check.current;
      clearInterval(t);
      document.removeEventListener("visibilitychange", verify);
    };
  }, [u, busy, refresh]);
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
                  ++check.current;
                  await browserCall("logout");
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
                ++check.current;
                await browserCall("login", { body: Object.fromEntries(f) });
                localStorage.setItem("nbbh:session-change",uid());
                user(await browserCall("me"));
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
          <Desk key={staffScope(u)} u={u} refresh={refresh} />
        )}
      </main>
    </>
  );
}
type DeskProps = { u: User; refresh: () => Promise<void> };
function Desk({ u, refresh }: DeskProps) {
  const [closed, close] = useState(false);
  useEffect(() => {
    if (u.activeShiftId) close(false);
  }, [u.activeShiftId]);
  // A second tab can replace the active shift without changing the staff ID.
  // Keep only the closing notice when the counter is recreated.
  return (
    <ShiftDesk key={u.activeShiftId ?? "off"} u={u} refresh={refresh}
      closed={closed} onClosed={() => close(true)} />
  );
}
function ShiftDesk({ u, refresh, closed, onClosed }: DeskProps & {
  closed: boolean; onClosed: () => void;
}) {
  const [float, setFloat] = useState(""),
    [pieces,setPieces]=useState<Piece[]>([]);
  const { busy, locked, pending, feedback, submit, refresh: reload } = useDeskPosting("shift");
  const familyCash = useFamilyCashRecovery();
  const blocked = busy || locked || familyCash.sending;
  const status = (
    <>
      {feedback}
      {locked && !pending && !busy && (
        <button type="button" onClick={() => reload(refresh)}>Refresh shift status</button>
      )}
    </>
  );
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
  const [replayRequest, requestReplay] = useState(0);
  useEffect(() => {
    if (!admin) return;
    const openReplays = () => {
      if (window.location.hash !== "#recovery-replays") return;
      tab("Study Room sources");
      requestReplay((id) => id + 1);
    };
    openReplays();
    window.addEventListener("hashchange", openReplays);
    return () => window.removeEventListener("hashchange", openReplays);
  }, [admin]);
  const [problem, setProblem] = useState("");
  const handover = useHandoverRecovery();
  const [returnId, focusReturn] = useState("");
  const reportDelivery = (bag:string) => {setProblem(bag); tab("Delivery exceptions")};
  if (cashier && !u.activeShiftId && getPending(u) === null)
    return (
      <>{status}
      <fieldset disabled={blocked} style={{display:"contents"}}>
      <form onKeyDown={requireExplicitAction}
        className="box narrow"
        onSubmit={(e) => {
          e.preventDefault();
          submit(() => ({
            op: "openShift",
            body: {
              locationId: loc(u),
              deviceId: u.deviceId,
              openingCashPaise: paise(float),
            },
            saved: () => {},
            read: refresh,
          }));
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
        <button disabled={blocked}>Open shift</button>
      </form>
      {queue && <details className="box">
        <summary>Practise family pickup without opening a shift</summary>
        <FamilyReplay navigate={tab}/>
      </details>}
      <Custody u={u}/></fieldset></>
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
          "Study Room sources",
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
      {cashier && status}
      <fieldset style={{display:"contents"}} disabled={blocked}>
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
      {cashier && (
        <div hidden={view !== "Checkout"}>
          {u.activeShiftId&&view==="Checkout"&&<CheckPayee key={u.activeShiftId}/>}
          <Counter u={u} active={view === "Checkout"} />
        </div>
      )}
      {view==="Cash custody"&&<Custody u={u}/>}
      {view === "Close shift" && cashier && (familyCash.panel ??
        <form onKeyDown={requireExplicitAction}
          className="box"
          onSubmit={(e) => {
            e.preventDefault();
            submit(() => {
              if (getPending(u) !== null)
                throw Error("Resolve the pending checkout first.");
              return {
                op: "closeShift",
                id: u.activeShiftId,
                version: 1,
                body: { countPaise: countTotal(pieces), pieces },
                saved: onClosed,
                read: refresh,
              };
            });
          }}
        >
          <h2>Blind count</h2>
          <Count pieces={pieces} set={setPieces}/>
          <button disabled={busy}>Submit count and close</button>
        </form>
      )}
      {view === "Orders" && queue && (familyCash.panel ?? handover.panel ?? <Queue u={u} submit={handover.submit} pay={familyCash.submit} />)}
      {view==="Packing bench"&&warehouse&&<Packing location={loc(u)} user={u}/>}
      {view === "School setup" && admin && <SchoolSetup user={u.userId} navigate={tab}/>}
      {view === "Quotation simulator" && admin && <QuotationSimulator key={u.userId} userId={u.userId}/>}
      {view === "Family bookshop" && admin && <FamilyShop navigate={tab}/>}
      {view === "Study Room sources" && admin && (
        <StudySources key={u.userId} replayRequest={replayRequest} />
      )}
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
      {view === "Hand over" && (handover.panel ?? <Handover familyAllowed={u.role === "PACKER"} submit={handover.submit} />)}
      {view === "Paid pickups" && <PaidPickups />}
      {view === "Pickup review" && admin && <PickupWatch />}
      {view==="Administration" && admin && <Controls user={u.userId}/>}
      {view === "Staff access" && admin && <StaffAccess userId={u.userId}/>}
      {["Imports","Import old records"].includes(view) && <Imports admin={admin} user={u.userId}/>}
      {view==="Search names"&&admin&&<Aliases location={loc(u)}/>}
      {view==="Approvals" && admin && <ReturnApprovals userId={u.userId}/>}
      {view==="Return" && cashier && <DirectEntry key={view} view="Return"/>}
      {(view==="Receive" || view==="Seal") && warehouse && <DirectEntry key={view} view={view}/>}
      {Object.hasOwn(lists,view) && <Tools key={view} view={view} u={u} navigate={tab}/>}
      <small className="no-print">
        Web checkout accepts cash and manual card tenders. Live UPI is disabled. Task guidance opens existing screens.
        Local invoice review is available in Administration.
      </small>
      </div>
      </div>
      </fieldset>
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
function CounterLookup({locationId,signal}:{locationId:string;signal:AbortSignal}){
  const [result,setResult]=useState<any>();
  const {busy,run,alert}=useTask();
  return <>
    <form onChange={()=>setResult(undefined)} onSubmit={e=>{
      e.preventDefault();
      const data=new FormData(e.currentTarget);
      const code=String(data.get("reference")).trim();
      const lookup=data.get("lookup");
      setResult(undefined);
      run(async()=>{
        if(!code)throw Error("Enter a reference");
        const data=lookup==="stock"
          ?await browserCall("availability",{query:{skuId:code,locationId},signal})
          :await browserCall(lookup==="intent"?"recovery":"invoice",{id:code,signal});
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
  </>
}
type CartAction = {
  op: "quote" | "holdCart" | "cancelCart";
  key: string;
  body: unknown;
  id?: string;
  version?: number;
};
function Counter({ u, active }: { u: User; active: boolean }) {
  const [term, search] = useState(""),
    [cursor,page]=useState<string|null>(null),
    [loaded, set] = useState<Product[]>(),
    [cart, update] = useState<Line[]>([]),
    [quote, price] = useState<any>(),
    [cash, tender] = useState(""),
    [method, setMethod] = useState<"CASH" | "CARD" | "SPLIT">("CASH"),
    [card, setCard] = useState(""),
    [cardRef, setCardRef] = useState(""),
    [confirmed, setConfirmed] = useState(false),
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
    const controller = new AbortController();
    let live = true;
    set(undefined);
    page(null);
    fail("");
    const t = setTimeout(
      () =>
        browserCall("products", { query: { locationId: loc(u), q: term }, signal: controller.signal })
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
      controller.abort();
      if (searchRevision.current === revision) searchRevision.current++;
      clearTimeout(t);
    };
  }, [term, receipt]);
  function clearPay() {
    setConfirmed(false);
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
  const [saved, setSaved] = useState<any[]>([]);
  const [cartNotice, setCartNotice] = useState("");
  const [retryDraft, setRetryDraft] = useState<CartAction>();
  const cartRead = useRef(0);
  async function refreshCarts(confirmed = "") {
    const read = ++cartRead.current;
    try {
      const data = await browserCall("heldCarts");
      if (read !== cartRead.current) return;
      setSaved(data.items);
      setCartNotice("");
    } catch {
      if (read !== cartRead.current) return;
      setSaved([]);
      setCartNotice(confirmed + "Refresh held carts to see the latest saved drafts.");
    }
  }
  useEffect(() => {
    void refreshCarts();
    return () => { cartRead.current++; };
  }, [u.activeShiftId, receipt]);

  async function sendDraft(action: CartAction) {
    const { op, ...request } = action;
    let result;
    try {
      result = await browserCall(op, request);
      if (op === "quote" && !matchesCounterQuote(request.body, result))
        throw Error("Check the original cart before taking payment.");
    } catch (e: any) {
      if (!e.status || e.status >= 500 || e.status === 408 || e.status === 429) {
        setRetryDraft(action);
        throw Error("No confirmation received. Retry the original cart action before collecting payment.");
      }
      setRetryDraft(undefined);
      throw e;
    }
    setRetryDraft(undefined);
    if (op === "quote") {
      rev.current = result.version;
      setSaved(list => list.map(d => d.id === intent ? { ...d, version: result.version } : d));
      if (Date.parse(result.expiresAt) <= Date.parse(result.serverTime)) {
        price(null);
        clearPay();
        throw Error("The quote expired. Review the sale again before collecting payment.");
      }
      price(result);
      return;
    }
    resetDraft();
    await refreshCarts(op === "holdCart" ? "Cart saved. " : "Cart cancelled. ");
  }
  function cancelHeld(id: string, version: number) {
    return sendDraft({
      op: "cancelCart", key: uid(), id, version, body: { shiftId: u.activeShiftId },
    });
  }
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
  async function finish(r: any, req: PendingCheckout) {
    if (!matchesCheckoutReceipt(req, r))
      throw Error("Receipt does not match this payment. Do not collect again. Check with a supervisor.");
    if (!(await clearCheckout(pendingKey(u), req)))
      throw Error("Checkout changed in another tab. Reload and verify the latest receipt.");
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
  async function post(req: PendingCheckout) {
    try {
      await finish(await browserCall("checkout", req), req);
    } catch (e: any) {
      if (checkoutRejected(e)) {
        if (!(await clearCheckout(pendingKey(u), req))) {
          throw Error("Checkout changed in another tab. Reload and verify the latest receipt.");
        }
        // After a reload the editor starts empty, even for a held cart.
        // Preserve the intent to let the server check its original version.
        renew(req.body.saleIntentId);
        rev.current = req.version;
        hold(null);
        price(null);
        clearPay();
        update(req.lines ?? []);
        mode(!!req.body.reservationConfirmed);
        setBags(req.bags ?? []);
        if (e.code === "CARD_SLIP_USED" || e.code === "PROOF_USED") {
          throw Error("This reference was already recorded. Do not collect payment again. Compare the terminal slip with the existing receipt and ask a supervisor to verify the sale.");
        }
      }
      throw e;
    }
  }
  useEffect(() => {
    if (!pending || busy) return;
    browserCall("command", { id: pending.key })
      .then((c) => {
        const receipt = checkoutLookup(c);
        if (receipt && stillPending(pendingKey(u), pending)) return finish(receipt, pending);
      })
      .catch((e) => setError(explain(e)));
  }, [pending]);
  if (pending === undefined)
    return (
      <div className="box stack" role="alert">
        <h2>Check the last payment</h2>
        <p>
          This counter cannot read the checkout recovery record. Do not take
          payment again or clear browser data. Ask a supervisor to compare
          the last receipt with the drawer and verify this device.
        </p>
      </div>
    );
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
              const c = await browserCall("command", { id: pending.key });
              const receipt = checkoutLookup(c);
              if (receipt) await finish(receipt, pending);
              else if (stillPending(pendingKey(u), pending)) await post(pending);
              else throw Error("Checkout changed in another tab. Reload and verify the latest receipt.");
            })
          }
        >
          Recover receipt
        </button>
      </div>
    );
  if (retryDraft)
    return (
      <div className="box stack">
        <h2>Check the cart</h2>
        <p>
          {retryDraft.op === "quote" ? "Price review" :
            retryDraft.op === "holdCart" ? "Save held cart" : "Cancel held cart"}
          {" · "}Do not collect payment until the cart is confirmed.
        </p>
        {alert}
        <button disabled={busy} onClick={() => run(() => sendDraft(retryDraft))}>
          Retry cart action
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
      {active && (
        <LookupPanel title="Check stock or find a receipt">
          {(signal) => <CounterLookup locationId={loc(u)} signal={signal} />}
        </LookupPanel>
      )}
      {cartNotice && (
        <div className="note">
          <p role="alert">{cartNotice}</p>
          <button onClick={() => run(() => refreshCarts())}>Refresh held carts</button>
        </div>
      )}
      {!!(bags.length||cart.length)&&<div className="actions">
        <button onClick={()=>run(async()=>{
          await sendDraft({op:"holdCart",key:uid(),body:draftBody()});
        })}>Hold cart</button>
        <button className="light" onClick={()=>run(async()=>{
          if(!confirm("Cancel this draft?"))return;
          if(saved.some(d=>d.id===intent))
            return cancelHeld(intent,rev.current);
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
            await cancelHeld(d.id,d.version);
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
                const bag = await browserCall("bag", { id: code });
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
                const next=await browserCall("products",{query:{locationId:loc(u),q:term,cursor}});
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
                      await sendDraft({op:"quote",key:uid(),body:draftBody()});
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
                      for (const payment of tenders) checkTender(payment.amountPaise, payment.reference);
                      const cashPaid = tenders.find(t => t.kind === "CASH")?.amountPaise ?? 0;
                      const cardPaid = tenders.find(t => t.kind === "CARD")?.amountPaise ?? 0;
                      if (!canSettleCash(total - cardPaid, cashPaid)) throw Error(cashGuidance);
                      const req = {
                        version: quote.version,
                        totalPaise: total,
                        quotedGroups: checkoutPrices(quote.groups),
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
                      if (!(await claimCheckout(pendingKey(u), req))) {
                        price(null);
                        clearPay();
                        throw Error(
                          "Another checkout needs verification on this counter. Do not collect again. Recover its receipt in the original tab or reload this page.",
                        );
                      }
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
                      onChange={(e) => {
                        clearPay();
                        setMethod(e.target.value as "CASH" | "CARD" | "SPLIT");
                      }}
                    >
                      <option value="CASH">Cash</option>
                      <option value="CARD">Card</option>
                      <option value="SPLIT">Split cash and card</option>
                    </select>
                  </label>
                  {method !== "CASH" && (
                    <>
                      <Amount label="Card amount" value={card} set={value => { setConfirmed(false); setCard(value); }} />
                      <label>
                        Card reference
                        <input
                          value={cardRef}
                          onChange={(e) => { setConfirmed(false); setCardRef(e.target.value); }}
                          required
                          maxLength={100}
                        />
                      </label>
                    </>
                  )}
                  {method === "CASH" && !countableCash(quote.totalPaise) && (
                    <p role="alert">{cashGuidance}</p>
                  )}
                  {method !== "CARD" && (
                    <Amount label="Cash received" value={cash} set={value => { setConfirmed(false); tender(value); }} />
                  )}
                  {method !== "CARD" &&
                    (() => {
                      let paid = 0,
                        valid = true;
                      try {
                        paid = paise(cash);
                        if (!countableCash(paid)) return <p role="alert">{cashGuidance}</p>;
                        if (method === "SPLIT") {
                          const cardPaise = paise(card);
                          valid = cardPaise > 0 && cardPaise < quote.totalPaise;
                          if (valid && !countableCash(quote.totalPaise - cardPaise))
                            return <p role="alert">{cashGuidance}</p>;
                          paid += cardPaise;
                        }
                      } catch {
                        return null;
                      }
                      return valid && paid > quote.totalPaise && countableCash(paid - quote.totalPaise) ? (
                        <strong>
                          Return {money(paid - quote.totalPaise)} change
                        </strong>
                      ) : null;
                    })()}
                  <label className="actions">
                    <input type="checkbox" required checked={confirmed}
                      onChange={(e) => setConfirmed(e.target.checked)} />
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
function Queue({ u, submit, pay }: { u: User; submit: ReleaseAction; pay: FamilyCashAction }) {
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
  const { run, busy, alert, lock, setError } = useTask();
  const seq = useRef(0);
  const inFlight=useRef(0);
  const load = async () => {
    const n = ++seq.current;
    inFlight.current=n;
    try {
      const data = await browserCall("queue", {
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
                    const x = op === "handover"
                      ? await submit(op, o, body)
                      : op === "cash" || op === "payGuestRefund"
                      ? await pay(op, o, body)
                      : await browserCall(op, { id: o.id, body, version: o.version });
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
                    {!error && !o.accessHold && !o.dispute && o.action==="CASH" && u.role==="CASHIER" && o.exception.state==="AUTHORIZED" && o.refundCodeReady && <form autoComplete="off" onKeyDown={requireExplicitAction} onChange={e=>{
                      const verified = e.currentTarget.elements.namedItem("verified");
                      if (verified instanceof HTMLInputElement && e.nativeEvent.target !== verified)
                        verified.checked = false;
                    }} onSubmit={e=>{
                      e.preventDefault();
                      const form = new FormData(e.currentTarget);
                      act("payGuestRefund",{recipientCode:form.get("recipientCode"),reference:form.get("reference"),amountPaise:o.exception.amountPaise,verified:true});
                      e.currentTarget.reset();
                    }}>
                      <p>Post once before paying. If the response is lost, check Guest cash history before handing over money.</p>
                      <label>Guest refund code<input name="recipientCode" autoComplete="off" maxLength={12} pattern="[A-Fa-f0-9]{12}" required/></label>
                      <label>Disbursement reference<input name="reference" required/></label>
                      <label><input type="checkbox" name="verified" required/>Receipt and recipient verified</label>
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
                            <form onKeyDown={requireExplicitAction} onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);act("revise",{childNumber:k+1,remove:f.getAll("remove"),reason:f.get("reason")})}}>
                              {child.items.map((i:any)=><label key={i.skuId}><input type="checkbox" name="remove" value={i.skuId}/>Remove {i.title}</label>)}
                              <label>Reason visible to family<input name="reason" required minLength={3}/></label>
                              <button>Send revised family quote</button>
                            </form></details>)}
                          {!o.childGroups && <details>
                            <summary>Propose changes</summary>
                            <form onKeyDown={requireExplicitAction}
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
                            <form onKeyDown={requireExplicitAction} onSubmit={e=>{e.preventDefault();const childBags=new FormData(e.currentTarget).getAll("childBag").map(x=>String(x).trim()||null);act("approve",childBags.some(Boolean)?{childBags}:{})}}>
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
                    o.state === "APPROVED" && !o.paymentReview && !o.accessHold && !o.dispute &&
                    !o.exception && !error && o.remainingSeconds>0 &&
                    (o.cashDue && o.action === "CASH" ? (
                      <form onKeyDown={requireExplicitAction}
                        onSubmit={(e) => {
                          e.preventDefault();
                          try {
                            const amountPaise = paise(String(new FormData(e.currentTarget).get("paid")));
                            if (!canSettleCash(o.totalPaise, amountPaise)) throw Error(cashReview);
                            act("cash", { amountPaise });
                          } catch (error) {
                            setError(explain(error));
                          }
                        }}
                      >
                        <b>Due {money(o.totalPaise)}</b>
                        {!countableCash(o.totalPaise) && <p role="alert">{cashReview}</p>}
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
                      <form onKeyDown={requireExplicitAction}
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
  Audit: "audit",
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
  const role = u.role, source = role === "WAREHOUSE" && loc(u) === "warehouse";
  const economics = view === "Economics" && role === "ADMIN";
  const [{ data, desk }, set] = useState<{ data?: any; desk?: any }>({});
  const [status, change] = useState<"loading" | "ready" | "failed">("loading");
  const pending = useRef<AbortController | null>(null);
  const active = useRef(false);
  const load = useCallback(async () => {
    // A save in a nested form may finish after the user changes desks.
    if (!active.current) return;
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    const signal = request.signal;
    change("loading");
    try {
      const [report, allocation] = await Promise.all([
        browserCall(lists[view], { signal }),
        economics ? browserCall("attributionDesk", { signal }) : undefined,
      ]);
      if (signal.aborted) return;
      set({ data: report, desk: allocation });
      change("ready");
      return report;
    } catch {
      if (signal.aborted) return;
      request.abort();
      // A report error after a successful save is not a failed posting.
      change("failed");
    } finally {
      if (pending.current === request) pending.current = null;
    }
  }, [view, economics]);
  useEffect(() => {
    active.current = true;
    void load();
    return () => {
      active.current = false;
      pending.current?.abort();
    };
  }, [load]);
  const current = status === "ready";
  const { items, nextCursor, requestId, serverTime, ...summary } = data || {};
  return (
    <fieldset>
      <div className="row">
        <h2>{view}</h2>
        <button className="soft" disabled={status === "loading"} onClick={load}>
          Refresh
        </button>
        {current && view === "Finance" && (
          <PrintLink className="button" href="/api/v1/reports/shift-control.xlsx">
            Download Excel
          </PrintLink>
        )}
      </div>
      {status === "loading" && <p role="status">Refreshing {view}…</p>}
      {status === "failed" && (
        <p role="alert" className="error">
          Report unavailable. Refresh {view} to check the latest figures before taking another action.
        </p>
      )}
      {view === "Finance" && role === "ADMIN" && <SchoolRegister />}
      {view === "Restock" && (
        <>
          <p className="note">Draft quantities do not reserve stock. Review existing supply before conversion.</p>
          {(role === "ADMIN" || source) && <Requisitions user={u.userId} source={source} reload={load} />}
          {["ADMIN", "MANAGER"].includes(role) && <Forecast />}
        </>
      )}
      {/* Keep draft inputs on retry, without displaying the previous snapshot. */}
      <div hidden={!current}>
        {economics && <Attribution user={u.userId} refresh={load} results={items} desk={desk} />}
        {data && view === "Finance" && <FinanceOverview report={data} navigate={navigate} />}
        {data && view !== "Finance" && !!Object.keys(summary).length && (
          <div className="box">
            <RecordFields row={summary} />
          </div>
        )}
        {["Finance", "Economics"].includes(view) ? null : items?.length === 0
          ? "No records"
          : items?.map((r: any, i: number) => (
              <div key={r.id ?? i} className="box stack">
                <RecordFields row={r} />
                {view === "Restock" && ["ADMIN", "MANAGER"].includes(role) && (
                  <Planning id={r.id} revision={r.revision} admin={role === "ADMIN"} reload={load} />
                )}
              </div>
            ))}
      </div>
    </fieldset>
  );
}

function Trade({ user }: { user: string }) {
  const [quotation,quoteMode]=useState(false),[sequence,refreshQuotes]=useState(0);
  const [channel,setChannel]=useState("ROUTED");
  const [rows, setRows]=useState([0]);
  const nextRow=useRef(1);
  const { run, submit, feedback, busy, pending, locked, refresh } = useDeskPosting("trade");
  const {data,load,reset,party,accountPanel,collectionPanel,invoicePanel,pendingRows,invoices}=useTradeRegister(run);
  useEffect(() => {
    run(load);
  }, []);
  const confirmPosting = (
    op: "tradeConfirm" | "verifyCollection",
    id: string,
    version: number,
  ) =>
    submit(() => {
      if (!confirm("Have you independently verified the evidence and amount? This posts to the ledger.")) return;
      return {
        op, id, version, body: {}, saved: () => {}, read: load,
        async rejected(code) {
          if (code === "STALE_VERSION") await load();
        },
      };
    });
  return (
    <fieldset className="stack" disabled={busy}>
      <div className="row">
        <h2>Trade and custody</h2>
        <button disabled={pending} onClick={() => refresh(load)}>Refresh</button>
      </div>
      {feedback}
      <fieldset disabled={locked} className="stack">
      {accountPanel}
      <Finance user={user} />
      <RouteChecks user={user} refresh={load}/>
      <RouteAgreements user={user} refresh={load}/>
      <CollectionHistory user={user} party={party} refresh={load}/>
      {data&&<Settlements user={user} revision={data} reload={load}/>}
      <WorkOrders user={user} reload={load} revision={sequence}/>
      <details className="box">
        <summary>Record delivered order</summary>
        <form onKeyDown={requireExplicitAction}
          onSubmit={(e) => {
            e.preventDefault();
            const f = e.currentTarget;
            submit(() => {
              const body: any = Object.fromEntries(new FormData(f));
              if(!body.stockFrom)delete body.stockFrom;
              body.lines=rows.map(i=>{
                const line={skuId:body["sku"+i].trim(),quantity:Number(body["qty"+i]),unitPaise:paise(body["price"+i]),costPaise:paise(body["cost"+i])};
                for(const prefix of ["sku","qty","price","cost"])delete body[prefix+i];
                return line;
              });
              if(quotation) body.expires=new Date(body.expires+"+05:30").toISOString();
              return {
                op: quotation ? "quoteCredit" : "tradeDraft",
                body,
                saved(){
                  if (quotation) {
                    refreshQuotes(n => n+1);
                    quoteMode(false);
                  }
                  setRows([0]);
                  setChannel("ROUTED");
                  f.reset();
                },
                read:reset,
              };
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
            <label>Commercial terms<input name="reason" minLength={3} required aria-describedby="quote-terms-audience"/></label>
            <small id="quote-terms-audience">These terms appear on the customer quotation. Keep purchase costs, margins and internal notes out of this field.</small>
            <small>Quotation approval does not reserve copies or grant credit.</small>
          </>}
          <label>
            Channel
            <select name="channel" value={channel} onChange={e=>setChannel(e.target.value)}>
              <option>ROUTED</option>
              <option>SCHOOL</option>
              <option>WHOLESALE</option>
            </select>
          </label>
          <label>Routed fulfilment
            <select name="stockFrom" key={channel} disabled={channel!=="ROUTED"}><option value="">{channel==="ROUTED"?"Default · publisher direct for routed sales":"Issue shop stock"}</option><option value="warehouse">Issue warehouse stock</option><option value="shop">Issue shop stock</option></select>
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
      {collectionPanel}
      {pendingRows.map((c: any) => (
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
      {invoicePanel}
      {invoices.map((x: any) => (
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
              {x.channel==="ROUTED"&&!x.dispute&&<details><summary>Open settlement dispute</summary><form onKeyDown={requireExplicitAction} className="row" onSubmit={e=>{e.preventDefault();const body=Object.fromEntries(new FormData(e.currentTarget));submit(()=>({
                op:"disputeRoute",body,id:x.id,version:x.version,saved:()=>{},read:load,
                async rejected(code){if(code==="STALE_VERSION")await load();}
              }));}}><label>Case reference<input required name="reference"/></label><label>Dispute reason<input required minLength={3} name="reason"/></label><label>Dispute proof<input required name="proof"/></label><button>Hold settlements</button></form></details>}
              {x.channel==="ROUTED"&&<p>{x.terms?x.terms.reference+" · "+x.terms.representative+" · "+(!x.terms.valid?"Expired":x.terms.methods.join(", ")||"Suspended"):"Agent collection requires approved terms."}</p>}
              {x.dispute?<p>Settlement held · {x.dispute}. Review under Collection history and reversals.</p>:x.channel==="ROUTED"&&x.authority!=="NONE"&&(!x.terms?.valid||!x.terms.methods.some((m:string)=>m!=="SETOFF"||!x.stock_from))?null:<details>
                <summary>Report settlement</summary>
                <SettlementForm key={x.terms?.reference??"direct"} x={x} load={load} submit={submit}/>
              </details>}
            </>
          )}
        </div>
      ))}
      </fieldset>
    </fieldset>
  );
}
