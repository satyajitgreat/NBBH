const standardMoney = (p: number | undefined) =>
  Number.isSafeInteger(p)
    ? new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
      }).format(p! / 100)
    : "Unknown";

export function money(paise: number | undefined) {
  if (paise === undefined || !Number.isSafeInteger(paise) || Math.abs(paise) < 1e15) return standardMoney(paise);
  const amount = BigInt(Math.abs(paise));
  return (paise < 0 ? "-" : "") + "₹" + (amount / BigInt(100)).toLocaleString("en-IN") +
    "." + String(amount % BigInt(100)).padStart(2, "0");
}

export function paise(s: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(s))
    throw Error("Enter rupees with up to two decimal places.");
  const [whole, fraction = ""] = s.split(".");
  const n = Number(whole + fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(n)) throw Error("Amount is too large.");
  return n;
}
