import { countableCash } from "../../packages/cash.js";
import {publicCatalogue} from "../../packages/contracts/bookshop.js";
import { checkPayoutReference } from "./cashEvidence.js";
import {
  digest,
  releaseHolds,
  remainingItems,
  looseChildren,
  outstandingChildren,
  check,
  sort,
  total,
  uuid,
  type DB,
} from "./core.js";
import { availableBag } from "./samples.js";

// Pass the merged SKU list, so sibling sets sharing a title use one line.
export function familyValue(items: any[]) {
  const value = total(items);
  check(
    items.length <= 100 && Number.isSafeInteger(value) && value > 0 && value <= 1e12,
    "ORDER_SIZE",
    422,
  );
  return value;
}

export async function familyQuote(db: DB, event: string, b: any) {
  const children = [];
  const combined = new Map<string, any>();
  for (const selection of [b, ...(b.siblings ?? [])]) {
    const raw = (
      await db.one(
        "select detail from published_recipes where event=$1 and id=$2 for share",
        event,
        selection.recipeId,
      )
    )?.detail;
    if (!raw) check(!(await db.one("select 1 from recipes where event=$1 and id=$2",event,selection.recipeId)), "RECIPE_REPLACED",412);
    const r=raw && publicCatalogue.shape.items.element.parse(raw);
    const exclude: string[] = selection.exclude;
    check(
      r &&
        new Set(exclude).size === exclude.length &&
        exclude.every((s) => r.items.some((i: any) => i.skuId === s)),
      "INVALID_COMBINATION",
      422,
    );
    const items = r.items.filter((i: any) => !exclude.includes(i.skuId));
    check(items.length, "NO_ITEMS", 422);
    for (const i of items) {
      const prev = combined.get(i.skuId);
      check(
        !prev ||
          (prev.pricePaise === i.pricePaise && prev.edition === i.edition),
        "INCOMPATIBLE_EDITION",
      );
      combined.set(i.skuId, {
        ...i,
        quantity: i.quantity + (prev?.quantity ?? 0),
      });
    }
    children.push({ ...r, items, exclude, omittedItems:r.items.filter((i:any)=>exclude.includes(i.skuId)), totalPaise: total(items) });
  }
  const items = [...combined.values()];
  return {
    ...children[0],
    items,
    totalPaise: familyValue(items),
    quoteId: uuid(),
    childGroups: children.length > 1 ? children : undefined,
  };
}
export async function reserveGuestBags(
  db: DB,
  o: any,
  ids: (string | null)[],
  source: string,
) {
  const groups = o.detail.childGroups ?? [o.detail];
  const sealed = ids.filter((id): id is string => !!id);
  check(
    sealed.length > 0 &&
      groups.length === ids.length &&
      new Set(sealed).size === sealed.length,
    "BAG_COUNT",
  );
  if (o.detail.childGroups) {
    o.detail.childBags = ids;
    for (const i of looseChildren(o.detail, outstandingChildren(o.detail)))
      await db.move(o.event, i.skuId, 0, i.quantity, source);
  }
  for (const id of [...sealed].sort()) {
    const child = groups[ids.indexOf(id)];
    const bag = await availableBag(db, id, o.event);
    check(
      child.recipeId === bag.recipe &&
        bag.items.length === child.items.length &&
        child.items.every((x: any) =>
          bag.items.some(
            (i: any) =>
              i.skuId === x.skuId &&
              i.quantity === x.quantity &&
              i.edition === x.edition,
          ),
        ),
      "BAG_MISMATCH",
    );
    const loc = o.event + "#" + id;
    for (const item of bag.items.sort(sort))
      await db.move(loc, item.skuId, 0, item.quantity, source);
  }
  o.detail.seals = sealed;
}

export async function guestException(
  db: DB,
  o: any,
  op: string,
  b: any,
  a: any,
) {
  const d = o.detail;
  const { childNumber, skuIds } =
    op === "guestRefund" ? b : (d.exception ?? {});
  const pending = remainingItems(d);
  let selected = pending;
  if (childNumber) {
    check(
      !skuIds &&
        d.childGroups &&
        (!d.seals || d.childBags) &&
        outstandingChildren(d).includes(childNumber) &&
        (!d.items.some((x: any) => x.released) || d.collectedChildren),
      "CHILD_SELECTION_UNAVAILABLE",
    );
    selected = d.childGroups[childNumber - 1].items;
  }
  if (skuIds) {
    check(
      !d.childGroups && !d.seals && new Set(skuIds).size === skuIds.length,
      "INVALID_SELECTION",
      422,
    );
    selected = pending.filter((x: any) => skuIds.includes(x.skuId));
    check(selected.length === skuIds.length, "INVALID_SELECTION", 422);
  }
  const amount = total(selected);
  check(
    amount > 0 && ["FUNDED", "PART_RELEASED"].includes(o.state),
    "NO_ADVANCE",
  );
  o.proof = null;
  if (op === "guestRefund") {
    check(!d.exception, "CASE_OPEN");
    const id = uuid();
    await db.all(
      "insert into guest_cases(id,order_id,receipt,invoice,owner,reason,amount,prior_state,selection) values($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      id,
      o.id,
      d.receiptId,
      d.invoiceId,
      a.uid,
      b.reason,
      amount,
      o.state,
      { childNumber, skuIds, items: selected },
    );
    d.exception = {
      childNumber,
      skuIds,
      id,
      state: "REVIEW",
      amountPaise: amount,
      reason: b.reason,
    };
    return;
  }
  const c = d.exception;
  check(c && c.amountPaise === amount, "CASE_MISMATCH");
  if (op === "decideGuestRefund") {
    check(
      c.state === "REVIEW" && a.uid !== o.cashier,
      "INDEPENDENT_REVIEW",
      403,
    );
    await db.all(
      "insert into guest_decisions(case_id,reviewer,approved,reason) values($1,$2,$3,$4)",
      c.id,
      a.uid,
      b.approve,
      b.reason,
    );
    if (b.approve) c.state = "AUTHORIZED";
    else {
      d.lastDecline = b.reason;
      delete d.exception;
    }
    return;
  }
  check(
    c.state === "AUTHORIZED" && a.shift && b.amountPaise === amount,
    "REFUND_NOT_AUTHORIZED",
  );
  const auth = await db.one(
    "select * from guest_decisions where case_id=$1 and approved",
    c.id,
  );
  check(auth && auth.reviewer !== a.uid, "INDEPENDENT_REVIEW", 403);
  check(countableCash(amount), "CASH_DENOMINATION", 422);
  check(
    Number(
      (await db.one("select refund_capacity($1,null,null) n", a.shift)).n,
    ) >= amount,
    "INSUFFICIENT_DRAWER_CASH",
  );
  const code = await db.one(
    "select id from guest_refund_codes where case_id=$1 and owner=$2 and revision=$3 and code_hash=$4 and expires>clock_timestamp()",
    c.id,
    o.owner,
    o.version,
    digest(c.id + ":" + b.recipientCode.toLowerCase()),
  );
  check(code, "REFUND_CODE_INVALID", 403);
  check(
    !b.reference.toLowerCase().includes(b.recipientCode.toLowerCase()),
    "SEPARATE_EVIDENCE_REQUIRED",
  );
  await checkPayoutReference(db, b.reference);
  await db.all(
    "insert into guest_refunds(case_id,receipt,shift,cashier,proof,amount,code_id) values($1,$2,$3,$4,$5,$6,$7)",
    c.id,
    d.receiptId,
    a.shift,
    a.uid,
    b.reference,
    amount,
    code.id,
  );
  await db.post(o.event, c.id, "Advances", "Cash", amount);
  c.state = "REFUNDED";
  if (amount === total(pending)) {
    await releaseHolds(db, { ...o, state: "APPROVED" });
    o.state = "REFUNDED";
  } else {
    const seal = childNumber ? d.childBags?.[childNumber - 1] : null;
    if (seal)
      check(
        await db.one(
          "select 1 from bags where id=$1 and loc=$2 and consumed is null for update",
          seal,
          o.event,
        ),
        "BAG_CONFLICT",
      );
    for (const i of [...selected].sort(sort)) {
      const line = d.items.find((x: any) => x.skuId === i.skuId);
      check(
        line &&
          !line.released &&
          (line.issuedQuantity ?? 0) +
            (line.refundedQuantity ?? 0) +
            i.quantity <=
            line.quantity,
        "NO_ADVANCE",
      );
      await db.move(
        seal ? o.event + "#" + seal : o.event,
        i.skuId,
        0,
        -i.quantity,
        c.id,
      );
      line.refundedQuantity = (line.refundedQuantity ?? 0) + i.quantity;
    }
    if (childNumber)
      d.refundedChildren = [...(d.refundedChildren ?? []), childNumber];
    delete d.exception;
  }
  d.refundHistory = [
    ...(d.refundHistory ?? []),
    { id: c.id, amountPaise: amount, childNumber, skuIds },
  ];
}
