import { type DB, check, uuid } from "./core.js";
import { denominations, countTotal, type Piece } from "../../packages/cash.js";

// Recheck the individual drops on legacy slips before posting or releasing cash.
export async function checkDeposit(db: DB, id: string, posted: boolean) {
  const valid = await db.one(
    `select d.id from deposit_register d
     where d.id=$1 and d.amount=(select sum(h.amount) from cash_handover h where h.id=any(d.members))
       and not exists(select from cash_handover h where h.id=any(d.members)
         and (h.accepted is not true or h.recipient is not null or h.loc<>d.loc or h.signer=h.maker))
       and not exists(select from deposit_members m left join deposit_reviews r using(deposit)
         where m.move_id=any(d.members) and m.deposit<>d.id and r.approved is not false
         and not exists(select from deposit_changes c where c.deposit=m.deposit and c.approved))
       and (not $2::boolean or (d.approved and d.maker<>d.reviewer and exists(
         select from journal j where j.id=d."journalId"::bigint and j.loc=d.loc
           and j.amount=d.amount and j.debit='Bank' and j.credit='Cash'
           and j.source='DEPOSIT-'||d.reference)))`,
    id,
    posted,
  );
  check(valid, "DEPOSIT_EVIDENCE_MISMATCH");
}

export async function clearHandovers(db: DB, id: string) {
  check(
    !(await db.one(
      "select from payout_register where shift=$1 and state in ('PENDING','AUTHORIZED')",
      id,
    )),
    "PAYOUT_PENDING",
  );
  check(
    !(await db.one(
      "select from cash_handover where accepted is null and (sender=$1 or recipient=$1)",
      id,
    )),
    "PENDING_HANDOVER",
  );
}
export async function recordCount(
  db: DB,
  id: string,
  uid: string,
  attempt: number,
  pieces: Piece[],
  reason: string,
  declared?: number,
) {
  const total = validateCount(pieces, declared);
  await db.all(
    "insert into drawer_counts(shift,attempt,actor,pieces,total,reason) values($1,$2,$3,$4,$5,$6)",
    id,
    attempt,
    uid,
    JSON.stringify(pieces),
    total,
    reason,
  );
  return { id, version: attempt };
}
export function validateCount(pieces: Piece[], declared?: number) {
  check(Array.isArray(pieces), "DENOMINATIONS_REQUIRED", 422);
  const total = countTotal(pieces);
  check(
    pieces.every((p) => denominations.includes(p.valuePaise)) &&
      new Set(pieces.map((p) => p.valuePaise)).size === pieces.length &&
      total <= 1e12,
    "INVALID_DENOMINATIONS",
    422,
  );
  check(declared === undefined || declared === total, "COUNT_MISMATCH", 422);
  return total;
}
export async function custody(
  db: DB,
  op: string,
  a: any,
  b: any,
  id: string,
  v: number,
) {
  const { one, all } = db,
    admin = a.role === "ADMIN";
  if (op === "cashDesk") {
    const moves = await all(
      `select *,amount::float8 "amountPaise" from cash_handover
     where $1 or (loc=$2 and (maker=$3 or receiver=$3)) order by created desc`,
      admin,
      a.loc,
      a.uid,
    );
    const tills = admin
      ? []
      : await all(
          "select id,uid from shifts where closed is null and loc=$1 and uid<>$2 order by uid",
          a.loc,
          a.uid,
        );
    const counts = admin
      ? await all(`select s.id,s.loc,s.uid,s.closed,s.expected::float8 expected,s.counted::float8 counted,s.latest::float8 latest,s.payouts::float8 payouts,s.status,s.investigator,s.unmatched,s.discrepancy,s.version,
     coalesce((select json_agg(r order by revision) from shift_reviews r where shift=s.id),'[]') history,
     coalesce((select json_agg(c order by attempt) from drawer_counts c where shift=s.id),'[]') attempts
     from shift_control s where s.closed is not null order by closed desc`)
      : await all(
          `select s.id,s.closed,max(c.attempt) version from shifts s join drawer_counts c on c.shift=s.id
      where uid=$1 and loc=$2 and closed is not null and not exists(select from shift_reviews r where r.shift=s.id and r.action='SIGN') group by s.id order by closed desc`,
          a.uid,
          a.loc,
        );
    const deposits = admin
      ? await all("select * from deposit_register order by created desc")
      : [];
    const payouts = await all(
      "select * from payout_register where $1 or (uid=$2 and loc=$3) order by requested desc",
      admin,
      a.uid,
      a.loc,
    );
    const corrections = admin
      ? await all("select * from deposit_changes order by created desc")
      : [];
    return { moves, tills, counts, deposits, payouts, corrections };
  }
  if (op === "depositCash") {
    const rows = await all(
      "select * from cash_moves where id=any($1::uuid[]) order by id for update",
      b.moveIds,
    );
    check(rows.length === b.moveIds.length, "INVALID_DROPS");
    const eligible = await all(
      `select h.loc,h.amount from cash_handover h where h.id=any($1::uuid[]) and h.recipient is null and h.accepted
    and not exists(select from deposit_members m left join deposit_reviews r using(deposit) where m.move_id=h.id and r.approved is not false
    and not exists(select from deposit_changes c where c.deposit=m.deposit and c.approved))`,
      b.moveIds,
    );
    check(
      eligible.length === rows.length &&
        eligible.every((x: any) => x.loc === eligible[0].loc),
      "INVALID_DROPS",
    );
    check(
      eligible.reduce((n: number, x: any) => n + Number(x.amount), 0) ===
        b.amountPaise,
      "DEPOSIT_MISMATCH",
    );
    const draft = await one(
      "insert into safe_deposits(id,reference,maker,reason,loc,amount) values($1,$2,$3,$4,$5,$6) returning id,1 version",
      uuid(),
      b.reference.toUpperCase(),
      a.uid,
      b.reason,
      eligible[0].loc,
      b.amountPaise,
    );
    await all(
      "insert into deposit_members select $1,unnest($2::uuid[])",
      draft.id,
      b.moveIds,
    );
    return draft;
  }
  if (op === "reviewDeposit") {
    const d = await one(
      "select * from safe_deposits where id=$1 for update",
      id,
    );
    check(
      d &&
        v === 1 &&
        !(await one("select from deposit_reviews where deposit=$1", id)),
      "STALE_VERSION",
      412,
    );
    check(d.maker !== a.uid, "INDEPENDENT_REVIEW", 403);
    if (b.approve) await checkDeposit(db, id, false);
    const journal = b.approve
      ? await one(
          "insert into journal(loc,source,debit,credit,amount) values($1,$2,'Bank','Cash',$3) returning id",
          d.loc,
          "DEPOSIT-" + d.reference,
          d.amount,
        )
      : null;
    await all(
      "insert into deposit_reviews(deposit,reviewer,approved,reason,journal_id) values($1,$2,$3,$4,$5)",
      id,
      a.uid,
      b.approve,
      b.reason,
      journal?.id ?? null,
    );
    return { id, version: 2 };
  }
  if (op === "recountCash") {
    const shift = await one(
      "select uid,loc,closed from shifts where id=$1 for update",
      id,
    );
    check(
      shift?.uid === a.uid && shift.loc === a.loc && shift.closed,
      "FORBIDDEN",
      403,
    );
    check(
      !(await one(
        "select from shift_reviews where shift=$1 and action='SIGN'",
        id,
      )),
      "SHIFT_SIGNED",
    );
    const last = await one(
      "select max(attempt) n from drawer_counts where shift=$1",
      id,
    );
    check(last.n === v, "STALE_VERSION", 412);
    return recordCount(db, id, a.uid, v + 1, b.pieces, b.reason);
  }
  if (op === "offerCash") {
    check(a.shift === b.shiftId, "FORBIDDEN", 403);
    if (b.recipient)
      check(
        await one(
          "select id from shifts where id=$1 and loc=$2 and uid<>$3 and closed is null for update skip locked",
          b.recipient,
          a.loc,
          a.uid,
        ),
        "INVALID_OR_BUSY_RECIPIENT",
      );
    const capacity = await one(
      "select refund_capacity($1,null,null) n",
      a.shift,
    );
    check(Number(capacity.n) >= b.amountPaise, "INSUFFICIENT_CASH");
    return one(
      "insert into cash_moves(id,reference,sender,recipient,amount,reason) values($1,$2,$3,$4,$5,$6) returning id,number,1 version",
      uuid(),
      b.reference.toUpperCase(),
      a.shift,
      b.recipient,
      b.amountPaise,
      b.reason,
    );
  }
  await one("select id from cash_moves where id=$1 for update", id);
  const row = await one("select * from cash_handover where id=$1", id);
  check(row && v === 1 && row.accepted === null, "STALE_VERSION", 412);
  const cancel = !b.accept && row.maker === a.uid && a.shift === row.sender;
  check(
    cancel ||
      (row.maker !== a.uid &&
        (row.recipient
          ? row.receiver === a.uid && a.shift === row.recipient
          : admin)),
    "FORBIDDEN",
    403,
  );
  await all(
    "insert into cash_signatures(move_id,signer,accepted,reason) values($1,$2,$3,$4)",
    id,
    a.uid,
    b.accept,
    b.reason,
  );
  return { id, version: 2 };
}
