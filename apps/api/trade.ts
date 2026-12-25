import { type DB, uuid, check } from "./core.js";
export async function trade(
  db: DB,
  op: string,
  a: any,
  b: any,
  id: string,
  v: number,
) {
  const { one, all, move, post } = db;
  if (op === "tradeList")
    return {
      items: await all("select * from exposure order by reference"),
      pending: await all(
        "select * from collections where verifier is null order by at",
      ),
    };
  if (op === "tradeDraft") {
    const debtor = await one("select * from debtors where id=$1", b.debtor);
    check(
      debtor && debtor.kind === (b.channel === "ROUTED" ? "SCHOOL" : b.channel),
      "UNKNOWN_DEBTOR",
    );
    const sku = await one("select * from products where sku=$1", b.skuId);
    check(
      sku &&
        (b.channel === "ROUTED" ||
          (sku.cost !== null && Number(sku.cost) === b.costPaise)),
      "CHECK_COST",
    );
    const invoice = b.unitPaise * b.quantity,
      cost = b.costPaise * b.quantity;
    check(
      invoice > 0 &&
        cost > 0 &&
        Number.isSafeInteger(invoice) &&
        Number.isSafeInteger(cost),
      "INVALID_TOTAL",
      422,
    );
    return one(
      "insert into trade(id,debtor,channel,reference,sku,quantity,invoice,cost,due_date,proof,authority,created_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id,version",
      uuid(),
      b.debtor,
      b.channel,
      b.reference,
      b.skuId,
      b.quantity,
      invoice,
      cost,
      b.dueDate,
      b.proof,
      b.authority,
      a.uid,
    );
  }
  const c =
    op === "verifyCollection"
      ? await one("select * from collections where id=$1 for update", id)
      : null;
  if (op === "verifyCollection")
    check(
      c && !c.verifier && c.creator !== a.uid && v === 1,
      "INDEPENDENT_REVIEW",
    );
  const t = await one(
    "select * from trade where id=$1 for update",
    c?.trade_id ?? id,
  );
  check(t && (c || t.version === v), "STALE_VERSION", 412);
  const loc = "trade/" + t.debtor;
  if (op === "tradeConfirm") {
    check(!t.confirmed_by && a.uid !== t.created_by, "INDEPENDENT_REVIEW");
    const debtor = await one(
      "select * from debtors where id=$1 for update",
      t.debtor,
    );
    const prior = await one(
      "select coalesce(sum(outstanding),0) n from exposure where debtor=$1 and confirmed_by is not null",
      t.debtor,
    );
    check(
      BigInt(prior.n) + BigInt(t.invoice) <= BigInt(debtor.credit_limit),
      "CREDIT_LIMIT",
    );
    if (t.channel !== "ROUTED") await move("shop", t.sku, -t.quantity, 0, t.id);
    await post(loc, t.id, "Receivable", "Sales", Number(t.invoice));
    await post(
      loc,
      t.id,
      "COGS",
      t.channel === "ROUTED" ? "Payable" : "Inventory",
      Number(t.cost),
    );
    return one(
      "update trade set confirmed_by=$2,version=version+1 where id=$1 returning id,version",
      id,
      a.uid,
    );
  }
  check(t.confirmed_by, "UNCONFIRMED");
  const x = await one("select * from exposure where id=$1", t.id);
  const kind = c?.kind ?? b.kind,
    amount = Number(c?.amount ?? b.amountPaise);
  check(
    kind === "BANK" || (t.channel === "ROUTED" && t.authority !== "NONE"),
    "NO_AUTHORITY",
  );
  check(
    amount > 0 &&
      amount <= Number(kind === "REMIT" ? x.custody : x.outstanding),
    "OVER_ALLOCATION",
  );
  if (!c)
    return one(
      "insert into collections(id,trade_id,kind,amount,reference,proof,creator) values($1,$2,$3,$4,$5,$6,$7) returning id,1 version",
      uuid(),
      id,
      kind,
      amount,
      b.reference,
      b.proof,
      a.uid,
    );
  await post(
    loc,
    id,
    kind === "COLLECT" ? "Custody" : "Bank",
    kind === "REMIT" ? "Custody" : "Receivable",
    amount,
  );
  await all("update collections set verifier=$2 where id=$1", id, a.uid);
  return one(
    "update trade set version=version+1 where id=$1 returning id,version",
    t.id,
  );
}
