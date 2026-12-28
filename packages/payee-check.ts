// A physical sign check is evidence about a single proposal, never a payment.
export type SignStatus =
  | { status: "UNCONFIGURED"; proposal: null; label: null }
  | {
      status: "VERIFIED" | "BLOCKED" | "CHECK_REQUIRED";
      proposal: string;
      label: string;
    };

export function validSignAddress(value: string) {
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,99}@[a-zA-Z0-9][a-zA-Z0-9.-]{1,63}$/.test(
    value.trim(),
  );
}
export function signResult(data: unknown, expected?: string): SignStatus {
  const x = data as Partial<SignStatus> | null;
  if (
    !expected &&
    x?.status === "UNCONFIGURED" &&
    x.proposal === null &&
    x.label === null
  )
    return { status: "UNCONFIGURED", proposal: null, label: null };
  if (
    !x ||
    typeof x.proposal !== "string" ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x.proposal) ||
    typeof x.label !== "string" ||
    !x.label.trim() ||
    x.label.length > 100 ||
    !(
      x.status === "BLOCKED" ||
      x.status === "VERIFIED" ||
      (!expected && x.status === "CHECK_REQUIRED")
    ) ||
    (expected && x.proposal !== expected)
  )
    throw Error("Refresh the approved physical sign before checking again.");
  return { status: x.status, proposal: x.proposal, label: x.label };
}
// A previous matching scan from this shift does not confirm a lost check.
export function currentSign(data: unknown, uncertain: string | null) {
  const status = signResult(data);
  if (status.status === "VERIFIED" && uncertain === status.proposal)
    return { ...status, status: "CHECK_REQUIRED" as const };
  return status;
}
