import React, { useEffect, useState, useRef } from "react";
export const money = (p: number | undefined) =>
  Number.isSafeInteger(p)
    ? new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
      }).format(p! / 100)
    : "Unknown";
export const stamp = (iso: string) =>
  iso
    ? new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) +
      " IST"
    : "";
export function paise(s: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(s))
    throw Error("Enter rupees with up to two decimal places.");
  const n = Math.round(Number(s) * 100);
  if (!Number.isSafeInteger(n)) throw Error("Amount is too large.");
  return n;
}
export function Header({
  children,
  label,
}: {
  children?: React.ReactNode;
  label: string;
}) {
  const [online, setOnline] = useState<boolean>();
  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);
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
            {online === undefined ? "" : online ? " · Online" : " · Offline"}
          </small>
        </div>
        {children}
      </div>
      {online === false && (
        <div role="alert" className="note">
          Offline. Reconnect to verify status before collecting money or handing
          over books.
        </div>
      )}
    </header>
  );
}
const guidance: Record<string, string> = {
  RESOLVE_CARTONS_FIRST: "Check every carton and resolve outstanding discrepancies before cancelling this order.",
  ORDER_CANCELLED: "This order was cancelled. Refresh the dock and check the purchase reference.",
  REQUISITION_PRICE_CHANGED: "Publisher terms changed. Supersede this request and submit a new one at the current price.",
};
export const explain = (e: any) =>
  [e.code, guidance[e.code] ?? (e.message !== e.code ? e.message : ""), e.requestId]
    .filter(Boolean).join(" · ") ||
  "Connection lost. Verify status before retrying.";
export function useTask() {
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
      {busy && <p role="status">Working…</p>}
      {error && (
        <p role="alert" className="error">
          {error}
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
