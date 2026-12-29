import { checkDeposit } from "./custody.js";
import { type DB, check, uuid } from "./core.js";

export async function shiftControl(
  db: DB,
  op: string,
  a: any,
  b: any,
  id: string,
  v: number,
) {
  const { one, all } = db;
  // Journal sources must use the same UUID spelling as PostgreSQL.
  id = id.toLowerCase();
  if (op === "correctDeposit" || op === "decideDepositCorrection") {
    await one("select pg_advisory_xact_lock(50050,1)");
    if (op === "correctDeposit") {
      const d = await one("select * from deposit_register where id=$1", id);
      check(
        d?.approved &&
          v === d.version &&
          !(await one(
            "select from deposit_changes where deposit=$1 and approved is not false",
            id,
          )),
        "STALE_VERSION",
        412,
      );
      await checkDeposit(db, id, true);
      check(
        !(await one(
          "select from live_bank_claims where journal_id=$1",
          d.journalId,
        )),
        "UNDO_BANK_MATCH_FIRST",
      );
      return one(
        "insert into deposit_corrections(id,deposit,reference,maker,reason) values($1,$2,$3,$4,$5) returning id,1 version",
        uuid(),
        id,
        b.reference.toUpperCase(),
        a.uid,
        b.reason,
      );
    }
    const c = await one("select * from deposit_changes where id=$1", id);
    check(c && v === 1 && c.approved === null, "STALE_VERSION", 412);
    check(c.maker !== a.uid, "INDEPENDENT_REVIEW", 403);
    let adjustment = null;
    if (b.approve) {
      await checkDeposit(db, c.deposit, true);
      check(
        !(await one(
          "select from live_bank_claims where journal_id=$1",
          c.journal_id,
        )),
        "UNDO_BANK_MATCH_FIRST",
      );
      adjustment = (
        await one(
          "insert into journal(loc,source,debit,credit,amount) select loc,$2,'Cash','Bank',amount from journal where id=$1 returning id",
          c.journal_id,
          "DEPOSIT-UNDO-" + id,
        )
      ).id;
    }
    await all(
      "insert into deposit_decisions(request,approved,reviewer,reason,adjustment) values($1,$2,$3,$4,$5)",
      id,
      b.approve,
      a.uid,
      b.reason,
      adjustment,
    );
    return { id, version: 2 };
  }
  if (op === "requestPayout") {
    check(a.shift === b.shiftId.toLowerCase(), "FORBIDDEN", 403);
    const shift = await one(
      "select refund_capacity(id,null,null) available from shifts where id=$1 and uid=$2 and loc=$3 and closed is null",
      a.shift,
      a.uid,
      a.loc,
    );
    check(
      shift && Number(shift.available) >= b.amountPaise,
      "INSUFFICIENT_CASH",
    );
    return one(
      "insert into till_payouts(id,shift,reference,payee,amount,reason) values($1,$2,$3,$4,$5,$6) returning id,1 version",
      uuid(),
      a.shift,
      b.reference.toUpperCase(),
      b.payee,
      b.amountPaise,
      b.reason,
    );
  }
  if (op === "reviewPayout" || op === "finishPayout") {
    // Serialize with close, recovery and other cash reservations on this drawer.
    if (a.role === "ADMIN")
      await one(
        "select id from shifts where id=(select shift from till_payouts where id=$1) for update",
        id,
      );
    const row = await one(
      "select p.*,s.closed from payout_register p join shifts s on s.id=p.shift where p.id=$1",
      id,
    );
    check(row && !row.closed && row.version === v, "STALE_VERSION", 412);
    if (op === "reviewPayout") {
      check(row.state === "PENDING", "PAYOUT_ALREADY_REVIEWED");
      check(row.uid !== a.uid, "INDEPENDENT_REVIEW", 403);
      await all(
        "insert into payout_reviews(payout,reviewer,approved,reason) values($1,$2,$3,$4)",
        id,
        a.uid,
        b.approve,
        b.reason,
      );
    } else {
      check(row.state === "AUTHORIZED", "PAYOUT_NOT_AUTHORIZED");
      check(
        (a.role === "CASHIER" &&
          a.shift === row.shift &&
          a.uid === row.uid &&
          a.loc === row.loc) ||
          (!b.paid && a.role === "ADMIN" && row.reviewer !== a.uid),
        "FORBIDDEN",
        403,
      );
      check(b.paid === Boolean(b.proof), "PAYMENT_PROOF_REQUIRED", 422);
      const journal = b.paid
        ? await one(
            "insert into journal(loc,source,debit,credit,amount) values($1,$2,'Expense','Cash',$3) returning id",
            row.loc,
            "PAYOUT-" + id,
            row.amount,
          )
        : null;
      await all(
        "insert into payout_results(payout,actor,paid,proof,reason,journal_id) values($1,$2,$3,$4,$5,$6)",
        id,
        a.uid,
        b.paid,
        b.proof?.toUpperCase() ?? null,
        b.reason,
        journal?.id ?? null,
      );
    }
    return { id, version: v + 1 };
  }
  if (op === "signShift") await one("select pg_advisory_xact_lock(50050,1)");
  await one("select id from shifts where id=$1 for update", id);
  const row = await one("select * from shift_control where id=$1", id);
  check(row && row.version === v, "STALE_VERSION", 412);
  check(row.status !== "SIGNED", "SHIFT_SIGNED");
  check(
    row.uid !== a.uid &&
      !(await one(
        "select from drawer_counts where shift=$1 and actor=$2",
        id,
        a.uid,
      )),
    "INDEPENDENT_REVIEW",
    403,
  );
  const action = op === "signShift" ? "SIGN" : b.action;
  if (action === "SIGN") {
    check(["READY", "REVIEW"].includes(row.status), "INVESTIGATION_REQUIRED");
    check(
      !(await one(
        "select from shift_reviews where shift=$1 and actor=$2 and action in ('TAKE','NOTE','FINDING')",
        id,
        a.uid,
      )),
      "INDEPENDENT_REVIEW",
      403,
    );
    check(!row.unmatched.length, "DROP_RECONCILIATION_REQUIRED");
    check(!(await one(`select from offline_conflicts c
      join offline_grants g on g.id=c.grant_id
      where g.shift=$1 and not exists(select from offline_resolutions where conflict=c.id)
      limit 1`,id)),"OFFLINE_REVIEW_REQUIRED");
    check(
      Number(row.expected) - Number(row.latest) === b.variancePaise,
      "VARIANCE_MISMATCH",
    );
  } else {
    check(row.discrepancy, "NO_DISCREPANCY");
    if (action === "TAKE") {
      check(
        row.status === "OPEN" ||
          (row.status === "INVESTIGATING" &&
            row.investigator !== a.uid &&
            !(await one(
              "select from users where uid=$1 and active",
              row.investigator,
            ))),
        "ALREADY_ASSIGNED",
      );
    } else if (action === "RETURN") {
      check(
        row.status === "REVIEW" && row.investigator !== a.uid,
        "INDEPENDENT_REVIEW",
        403,
      );
    } else {
      check(
        row.status === "INVESTIGATING" && row.investigator === a.uid,
        "INVESTIGATOR_REQUIRED",
        403,
      );
      if (action === "FINDING" && row.attempt === 1)
        check(
          !(await one("select from users where uid=$1 and active", row.uid)),
          "RECOUNT_REQUIRED",
        );
    }
  }
  await all(
    "insert into shift_reviews(shift,revision,actor,action,reason,proof,attempt,expected,counted) values($1,$2,$3,$4,$5,$6,$7,$8,$9)",
    id,
    v - row.attempt,
    a.uid,
    action,
    b.reason,
    b.proof,
    row.attempt,
    row.expected,
    row.latest,
  );
  return { id, version: v + 1 };
}
