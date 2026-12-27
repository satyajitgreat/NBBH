// Report the original collection and the current disposition of each unit.
// A later physical return of a handed-over unit has its own voucher.
export function orderStatement(
  items: any[],
  state: string,
  gross: number,
  refund: number,
) {
  let collected = 0,
    awaiting = 0,
    refunded = 0;
  const lines = items.map((item) => {
    const issued = item.issuedQuantity ?? (item.released ? item.quantity : 0);
    const cancelled =
      state === "REFUNDED"
        ? item.quantity - issued
        : (item.refundedQuantity ?? 0);
    const pending = item.quantity - issued - cancelled;
    if (
      ![issued, cancelled, pending, item.pricePaise].every(
        (n) => Number.isSafeInteger(n) && n >= 0,
      )
    )
      throw Error("Inconsistent order quantities");
    collected += issued * item.pricePaise;
    awaiting += pending * item.pricePaise;
    refunded += cancelled * item.pricePaise;
    return { sku: item.skuId, issued, pending, cancelled };
  });
  if (
    !Number.isSafeInteger(gross) ||
    collected + awaiting + refunded !== gross ||
    refunded !== refund
  )
    throw Error("Inconsistent order allocation");
  return { lines, collected, awaiting, refunded };
}
