import { changeBank, linkReversal, reversalOption } from "./bankChanges.js";
import { mapping, settle } from "./bankMapping.js";
import { type DB, check, uuid } from "./core.js";
export const financeOps = new Set([
  "returnPolicies",
  "proposeReturnPolicy",
  "reviewReturnPolicy",
  "mapBankEntries",
  "reviewBankMap",
  "bankDesk",
  "importBankStatement",
  "reviewBankRow",
  "matchSettlement",
  "splitBankMatch",
  "correctBankMap",
  "undoBankMatch",
  "reviewBankChange",
]);
export async function finance(
  db: DB,
  op: string,
  a: any,
  b: any,
  id: string,
  v: number,
) {
  const { one, all } = db;
  if (op === "returnPolicies")
    return {
      items: await all(
        "select * from return_policy_register order by debtor,effective desc,reference",
      ),
    };
  // Bank review decisions must see a consistent set of outstanding portions and routes.
  if (
    op !== "bankDesk" &&
    op !== "proposeReturnPolicy" &&
    op !== "reviewReturnPolicy"
  )
    await one("select pg_advisory_xact_lock(50050,1)");
  if (["correctBankMap", "undoBankMatch", "reviewBankChange"].includes(op))
    return changeBank(db, op, a.uid, b, id, v);
  if (op === "mapBankEntries" || op === "reviewBankMap")
    return mapping(db, op, a, b, id, v);
  if (op === "bankDesk")
    return {
      changes: await all(
        "select * from bank_change_register order by reference",
      ),
      mappings: await all("select * from mapping_register order by id"),
      items: await all(
        "select * from bank_register order by date desc,batch,reference",
      ),
      unmatched: await all(
        "select * from bank_open order by date desc,reference",
      ),
    };
  if (op === "proposeReturnPolicy") {
    check(
      await one("select id from debtors where id=$1", b.debtor),
      "UNKNOWN_DEBTOR",
    );
    return one(
      "insert into return_policies(id,debtor,effective,days,allow_exception,reference,reason,maker) values($1,$2,$3,$4,$5,$6,$7,$8) returning id,1 version",
      uuid(),
      b.debtor,
      b.effective,
      b.days,
      b.allowException,
      b.reference.toUpperCase(),
      b.reason,
      a.uid,
    );
  }
  if (op === "importBankStatement") {
    const account = b.account.toUpperCase();
    const rows = b.rows.map((x: any) => ({
      ...x,
      reference: x.reference.toUpperCase(),
      reversalOf: x.reversalOf?.toUpperCase(),
    }));
    check(
      new Set(rows.map((x: any) => x.reference)).size === rows.length,
      "DUPLICATE_BANK_REFERENCE",
      422,
    );
    // Booking dates are validated as ISO text by the shared request schema.
    // Use the database clock once for the batch before writing any evidence.
    const { today } = await one(
      "select to_char(now() at time zone 'Asia/Kolkata','YYYY-MM-DD') today",
    );
    for (const row of rows) {
      check(!row.date.startsWith("0000-"), "INVALID_BANK_DATE", 422);
      check(row.date <= today, "FUTURE_BANK_DATE", 422);
    }
    // Serialize imports for the same account, including retries with a different batch name.
    await one("select pg_advisory_xact_lock(hashtext($1))", "bank:" + account);
    check(
      !(await one(
        `select 1 from bank_rows r join bank_batches h on h.id=r.batch_id
 left join bank_reviews v on v.row_id=r.id where h.account=$1 and r.reference=any($2)
 and not exists(select from approved_bank_changes x where x.row_id=r.id) and (v.row_id is null or v.journal_id is not null or cardinality(v.members)>0)`,
        account,
        rows.map((x: any) => x.reference),
      )),
      "DUPLICATE_BANK_REFERENCE",
    );
    const batch = await one(
      "insert into bank_batches(id,reference,account,maker) values($1,$2,$3,$4) returning id,1 version",
      uuid(),
      b.reference.toUpperCase(),
      account,
      a.uid,
    );
    for (const x of rows) {
      check(
        !x.reversalOf ||
          (x.reversalOf !== x.reference && x.direction === "OUT"),
        "INVALID_REVERSAL",
        422,
      );
      await all(
        "insert into bank_rows values($1,$2,$3,$4,$5,$6,$7,$8)",
        uuid(),
        batch.id,
        x.date,
        x.rail,
        x.direction,
        x.reference,
        x.amountPaise,
        x.reversalOf ?? null,
      );
    }
    return batch;
  }
  check(
    /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id),
    "INVALID_ID",
    422,
  );
  if (op === "reviewReturnPolicy") {
    const p = await one(
      "select * from return_policies where id=$1 for update",
      id,
    );
    check(
      p &&
        v === 1 &&
        !(await one("select 1 from policy_reviews where policy_id=$1", id)),
      "STALE_VERSION",
      412,
    );
    check(p.maker !== a.uid, "INDEPENDENT_REVIEW", 403);
    await one("select id from debtors where id=$1 for update", p.debtor);
    if (b.approve)
      check(
        !(await one(
          "select 1 from return_policies q join policy_reviews r on r.policy_id=q.id where q.debtor=$1 and q.effective=$2 and r.approved",
          p.debtor,
          p.effective,
        )),
        "DUPLICATE_EFFECTIVE_DATE",
      );
    await all(
      "insert into policy_reviews(policy_id,reviewer,approved,reason) values($1,$2,$3,$4)",
      id,
      a.uid,
      b.approve,
      b.reason,
    );
  } else {
    const booking = await one(
      "select booked <= (now() at time zone 'Asia/Kolkata')::date eligible from bank_rows where id=$1 for update",
      id,
    );
    const row = await one("select * from bank_register where id=$1", id);
    check(row && row.version === v && v === 1, "STALE_VERSION", 412);
    check(row.maker !== a.uid, "INDEPENDENT_REVIEW", 403);
    // A previously imported future row may still be declined.
    if (op !== "reviewBankRow" || b.approve)
      check(booking?.eligible, "FUTURE_BANK_DATE", 422);
    if (op === "matchSettlement" || op === "splitBankMatch")
      return settle(db, row, b, a.uid);
    if (!row.reversalOf || !b.approve)
      check(!b.feeRefundPaise, "INVALID_FEE_REFUND", 422);
    if (b.approve)
      check(
        row.candidates.length === 1 && row.candidates[0] === b.journalId,
        "BANK_MATCH_REQUIRED",
      );
    const reversal =
      b.approve && row.reversalOf ? await reversalOption(db, row, b) : null;
    await all(
      "insert into bank_reviews(row_id,journal_id,reviewer,reason) values($1,$2,$3,$4)",
      id,
      b.approve ? b.journalId : null,
      a.uid,
      b.reason,
    );
    if (reversal) await linkReversal(db, row, reversal);
  }
  return { id, version: 2 };
}
