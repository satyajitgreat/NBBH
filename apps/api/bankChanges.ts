import { type DB, check, uuid } from "./core.js";

async function openRoute(db: DB, id: string, version: number) {
  const row = await db.one('select * from bank_open where "journalId"=$1', id);
  check(row && row.revision === version && row.account, "STALE_VERSION", 412);
  check(row.amountPaise === row.grossPaise, "BANK_ROUTE_IN_USE");
  return row;
}
async function reversible(db: DB, id: string, version: number) {
  const row = await db.one("select * from bank_register where id=$1", id);
  check(
    row && row.version === version && row.state === "MATCHED",
    "STALE_VERSION",
    412,
  );
  check(
    !(await db.one(
      "select from bank_reversals r join live_bank_claims c on c.row_id=r.row_id join bank_claims old on old.journal_id=r.prior_journal where old.row_id=$1",
      id,
    )),
    "UNDO_LINKED_REVERSAL_FIRST",
  );
  return row;
}
export async function changeBank(
  db: DB,
  op: string,
  uid: string,
  b: any,
  id: string,
  v: number,
) {
  const { one, all } = db;
  if (op !== "reviewBankChange") {
    const route = op === "correctBankMap";
    const old = route
      ? await openRoute(db, id, v)
      : await reversible(db, id, v);
    const account = b.account?.toUpperCase();
    if (route)
      check(
        account !== old.account || b.rail !== old.rail,
        "UNCHANGED_MAPPING",
        422,
      );
    return one(
      `insert into bank_changes(id,reference,maker,reason,row_id,journal_id,old_account,old_rail,revision,account,rail)
values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id,1 version`,
      uuid(),
      b.reference.toUpperCase(),
      uid,
      b.reason,
      route ? null : id,
      route ? id : null,
      old.account,
      old.rail,
      v,
      account,
      b.rail,
    );
  }
  const request = await one(
    "select * from bank_changes where id=$1 for update",
    id,
  );
  check(
    request &&
      v === 1 &&
      !(await one("select from bank_change_reviews where request=$1", id)),
    "STALE_VERSION",
    412,
  );
  check(request.maker !== uid, "INDEPENDENT_REVIEW", 403);
  let adjustment = null;
  if (b.approve) {
    if (request.journal_id)
      await openRoute(db, request.journal_id, request.revision);
    else {
      await reversible(db, request.row_id, request.revision);
      const prior = await one(
        `select j.* from journal j where id in
(select journal_id from bank_fees where row_id=$1 union all select adjustment from bank_reversals where row_id=$1)`,
        request.row_id,
      );
      if (prior) {
        const posted = await one(
          "insert into journal(loc,source,debit,credit,amount) values($1,$2,$3,$4,$5) returning id",
          prior.loc,
          "BANKUNDO:" + request.id,
          prior.credit,
          prior.debit,
          prior.amount,
        );
        adjustment = posted.id;
      }
    }
  }
  await all(
    "insert into bank_change_reviews(request,reviewer,approved,reason,adjustment) values($1,$2,$3,$4,$5)",
    id,
    uid,
    b.approve,
    b.reason,
    adjustment,
  );
  // A verified safe deposit underpins the signature. Preserve it and require fresh review.
  if (b.approve && request.row_id) {
    await all(`insert into shift_reviews(shift,revision,actor,action,reason,proof,attempt,expected,counted)
      select s.id,s.version-s.attempt,$2,'REOPEN',$3,$4,s.attempt,s.expected,s.latest
      from shift_control s where s.status='SIGNED' and exists(
        select from bank_claims c join deposit_reviews d on d.journal_id=c.journal_id
        join deposit_members m using(deposit) join cash_moves h on h.id=m.move_id
        where c.row_id=$1 and h.sender=s.id)`,request.row_id,uid,b.reason,request.reference);
  }
  return { id, version: 2 };
}
export async function reversalOption(db: DB, row: any, b: any) {
  const option = await db.one(
    "select * from reversal_options where row_id=$1 and journal_id=$2",
    row.id,
    b.journalId,
  );
  check(
    option && Number(option.refund) === (b.feeRefundPaise ?? 0),
    "CONFIRM_FEE_REFUND",
  );
  return option;
}
export async function linkReversal(db: DB, row: any, option: any) {
  let adjustment = null;
  if (Number(option.refund)) {
    const j = await db.one(
      `insert into journal(loc,source,debit,credit,amount)
select j.loc,$2,'Bank','BankFees',$3 from bank_fees f join journal j on j.id=f.journal_id where f.row_id=$1 returning id`,
      option.original,
      "BANKREFUND:" + row.id,
      option.refund,
    );
    adjustment = j.id;
  }
  await db.all(
    "insert into bank_reversals(row_id,original,refund,adjustment,prior_journal) values($1,$2,$3,$4,$5)",
    row.id,
    option.original,
    option.refund,
    adjustment,
    option.prior_journal,
  );
}
