import { cashReview } from "../cash";
import {call} from "../api-client";
import React, { useEffect, useState, useRef } from "react";
import { money } from "./rupees";
export { money, paise } from "./rupees";
export const stamp = (iso: string) =>
  iso
    ? new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) +
      " IST"
    : "";
export function Header({
  children,
  label,
  school=false,
  translate = label => label,
}: {
  school?: boolean;
  translate?: (label: string) => string;
  children?: React.ReactNode;
  label: string;
}) {
  const status=useServiceStatus(school);
  const { online } = status;
  return (
    <header>
      <div className="head">
        <svg width="50" height="46" viewBox="0 0 50 46" aria-hidden>
          <path
            d="M25 12Q18 5 5 5V34Q18 34 25 41Q32 34 45 34V5Q32 5 25 12Z"
            stroke="#ffc15e"
            strokeWidth="3"
            fill="none"
          />
          <path
            d="M25 12V40M11 15L19 18M11 22L19 25M39 15L31 18M39 22L31 25"
            stroke="#ffc15e"
            strokeWidth="3"
          />
        </svg>
        <div className="grow">
          <b>Navin Bharati Book House</b>
          <small>
            {label}{" "}
            {online === undefined ? "" : " · " + translate(online ? "Online" : "Offline")}
          </small>
        </div>
        {children}
      </div>
      <StatusNotice {...status} translate={translate}/>
    </header>
  );
}
function useServiceStatus(school:boolean) {
  const [online, setOnline] = useState<boolean>();
  const [mode, setMode] = useState<string>();
  useEffect(() => {
    let sequence=0;
    function disconnected(){
      // A reply started before disconnect cannot establish current reachability.
      ++sequence;
      setOnline(false);
      setMode("UNKNOWN");
    }
    function reconnected(){
      ++sequence;
      setOnline(true);
      setMode("UNKNOWN");
      void refresh();
    }
    async function refresh(){
      // The OS connectivity hint can be false on a functioning local network.
      if(document.hidden)return;
      const current=++sequence;
      try{
        const status=await call(school?"schoolMode":"counterMode");
        if(current===sequence){setOnline(true);setMode(status.mode);}
      }catch{
        if(current===sequence){setOnline(navigator.onLine);setMode("UNKNOWN");}
      }
    }
    setOnline(navigator.onLine);
    void refresh();
    const timer=setInterval(refresh,30000);
    document.addEventListener("visibilitychange",refresh);
    window.addEventListener("online",reconnected);
    window.addEventListener("offline",disconnected);
    window.addEventListener("service-change",refresh);
    return ()=>{
      ++sequence;
      clearInterval(timer);
      document.removeEventListener("visibilitychange",refresh);
      window.removeEventListener("online",reconnected);
      window.removeEventListener("offline",disconnected);
      window.removeEventListener("service-change",refresh);
    };
  },[school]);
  return {online,mode};
}
export function SchoolNotice({ translate }: { translate?: (label: string) => string }){
  const status=useServiceStatus(true);
  return <StatusNotice {...status} translate={translate}/>;
}
function StatusNotice({online,mode,translate = label => label}:{online?:boolean;mode?:string;translate?:(label:string)=>string}){
  return <>
      {online && mode && mode!=="OPEN" && <div role="alert" className="note">
        {translate(mode==="PICKUP_ONLY"?"Paid pickups only. New payments are paused.":mode==="HOLD"?"Transactions and pickups are paused. Keep your receipts and check order status.":"Cannot verify service status. Check with staff before exchanging money or books.")}
      </div>}
      {online === false && (
        <div role="alert" className="note">
          {translate("Offline. Reconnect to verify status before collecting money or handing over books.")}
        </div>
      )}
  </>;
}

const guidance: Record<string, string> = {
  CASH_DENOMINATION: cashReview,
  DEPOSIT_EVIDENCE_MISMATCH: "The deposit does not match its cash handovers or original posting. Ask accounting to reconcile the slip.",
  SETTLEMENT_JOURNAL_MISMATCH: "The original journal does not match this settlement. Pause payment and ask accounting to reconcile the document.",
  ACCOUNT_EXISTS: "Check the staff directory. This ID already belongs to an account or invitation.",
  EMAIL_EXISTS: "Another assignment uses this email address. Confirm the employee’s details before inviting them.",
  ACCOUNT_DISABLED: "Refresh access and allocations. This account is no longer active.",
  INVITATION_REVOKED: "This invitation has been withdrawn. Refresh the staff directory.",
  ALREADY_USED: "This invitation was already activated. Refresh the directory to review the active account.",
  FRESH_MFA_REQUIRED: "Verify your administrator session in Staff access with a fresh authenticator code, then try again.",
  FAMILY_PICKUP_UNAVAILABLE: "No single open order matches this code at this school. Check the order and ask the family for their latest code.",
  FAMILY_PICKUP_PAUSED: "Pickup is paused. Check the order with the reviewer before handing out any items.",
  FUTURE_BANK_DATE: "Check the booking date in India. Future entries cannot be imported or matched. Decline an incorrect row or wait until its booking date.",
  INVALID_BANK_DATE: "Check the statement year, month and day.",
  SET_DISCOUNT_TOO_HIGH: "At least one copy would have no refund value. Ask an administrator to lower the full-set discount in Stock control, then review the sale again.",
  PACK_REQUIRED: "Confirm packing in Orders before checking this code again.",
  PROOF_INVALID: "Check the order and ask the family for the latest pickup code.",
  SCAN_ALL_SEALS: "Check the bag labels and scan every required seal in order.",
  RESOLVE_CARTONS_FIRST: "Check every carton and resolve outstanding discrepancies before cancelling this order.",
  ORDER_CANCELLED: "This order was cancelled. Refresh the dock and check the purchase reference.",
  REQUISITION_PRICE_CHANGED: "Publisher terms changed. Supersede this request and submit a new one at the current price.",
};
export const explain = (e: any) =>
  e.code==="INTEGRITY_REVIEW_REQUIRED" ? "Verify reconciliation and every outstanding allocation before resuming." :
  e.code==="ALREADY_ESCALATED" ? "Another administrator escalated this conflict. Refresh the conflict list." :
  e.code==="EDITION_NOT_MATCHED" ? "Verify only exact matches. Decline the comparison and document the discrepancy." :
  e.code==="LIST_ITEM_NOT_FOUND" ? "The SKU is absent from this published list. Refresh edition history." :
  e.code==="INDEPENDENT_REVIEW" ? "A different administrator must review this request." :
  e.code==="SERVICE_PAUSED" ? "Transactions are paused for an incident review. Do not collect or pay cash. Preserve offline receipts and check the last recorded status." :
  e.code==="CHECK_EXCHANGE_CASH" ? "Enter the actual cash received in 50-paise steps." :
  e.code==="CHECK_EXCHANGE_PAYOUT" ? "Enter a separate payout reference for the cheaper replacement." :
  e.code==="REFUND_CODE_INVALID" ? "Ask the guest for a fresh refund code. No payment was recorded." :
  e.code==="CARD_SLIP_USED" ? "This card reference was already recorded. Check the existing receipt before trying again." :
  e.code==="RETURN_WINDOW_CLOSED" ? "This purchase is past its approved return deadline. Check the original receipt and policy." :
  e.code==="DIGITAL_PAYMENT_REVIEW"
    ? "A digital payment needs checking. Do not pay or collect cash again. Ask the payment desk to verify every attempt."
    : e.code==="PAYMENT_CHANGED"
    ? "New payment evidence arrived. Refresh the payment desk and check all settlement members before deciding."
    : e.code==="OFFLINE_REVIEW_REQUIRED"
    ? "Open Staff access and reconcile offline conflicts for this drawer before sign-off."
    : [e.code, guidance[e.code] ?? (e.message !== e.code ? e.message : ""), e.requestId]
    .filter(Boolean).join(" · ") ||
  "Connection lost. Verify status before retrying.";
export function useTask(translate:(label:string)=>string = label=>label) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    lock = useRef(false);
  async function run(task: () => Promise<unknown>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  const alert = (
    <>
      {busy && <p role="status">{translate("Working…")}</p>}
      {error && (
        <p role="alert" className="error">
          {translate(error)}
        </p>
      )}
    </>
  );
  return { busy, run, alert, setError, lock };
}
export function Amount({
  label,
  value,
  set,
}: {
  label: string;
  value: string;
  set: (n: string) => void;
}) {
  return (
    <label>
      {label} (₹)
      <input
        required
        inputMode="decimal"
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
}
export function Lines({ items }: { items: any[] }) {
  return (
    <div>
      {items?.map((i, k) => (
        <div key={k} className="line row">
          <span>
            {i.disposition === "EXCLUDE" ? "Excluded · " : ""}
            {i.quantity} × {i.title || i.skuId}{i.edition&&" · "+i.edition}{i.optional&&" · Optional"}
          </span>
          {i.pricePaise != null && i.disposition !== "EXCLUDE" && (
            <b>{money(i.netPaise ?? i.pricePaise * i.quantity)}</b>
          )}
        </div>
      ))}
    </div>
  );
}
