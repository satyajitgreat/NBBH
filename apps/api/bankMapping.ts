import { type DB, check, uuid } from "./core.js";
async function eligible(db: DB, ids: string[]) {
  const rows = await db.all(
    'select * from bank_open where "journalId"=any($1) and account is null',
    ids,
  );
  check(rows.length === ids.length, "BANK_ROUTE_CONFLICT");
}
export async function mapping(
  db: DB,
  op: string,
  a: any,
  b: any,
  id: string,
  v: number,
) {
  if (op === "mapBankEntries") {
    await eligible(db, b.journalIds);
    const draft = await db.one(
      "insert into bank_maps(id,account,rail,maker,reason) values($1,$2,$3,$4,$5) returning id,1 version",
      uuid(),
      b.account.toUpperCase(),
      b.rail,
      a.uid,
      b.reason,
    );
    await db.all(
      "insert into bank_map_lines select $1,unnest($2::bigint[])",
      draft.id,
      b.journalIds,
    );
    return draft;
  }
  const m = await db.one("select * from bank_maps where id=$1 for update", id);
  check(
    m &&
      v === 1 &&
      !(await db.one("select from bank_map_reviews where mapping=$1", id)),
    "STALE_VERSION",
    412,
  );
  check(m.maker !== a.uid, "INDEPENDENT_REVIEW", 403);
  if (b.approve) {
    const lines = await db.all(
      "select journal_id from bank_map_lines where mapping=$1 order by journal_id",
      id,
    );
    await eligible(
      db,
      lines.map((x) => x.journal_id),
    );
    await db.all(
      "insert into bank_routes(journal_id,account,rail,mapping) select journal_id,$2,$3,$1 from bank_map_lines where mapping=$1 order by journal_id",
      id,
      m.account,
      m.rail,
    );
  }
  await db.all(
    "insert into bank_map_reviews(mapping,reviewer,approved,reason) values($1,$2,$3,$4)",
    id,
    a.uid,
    b.approve,
    b.reason,
  );
  return { id, version: 2 };
}
export async function settle(db: DB, row: any, b: any, uid: string) {
  const fee = b.feePaise ?? 0;
  check(row.state === "UNMATCHED" && !row.reversalOf, "SINGLE_MATCH_REQUIRED");
  const parts = b.portions
    ? Object.fromEntries(
        b.portions.map((p: any) => [p.journalId, p.amountPaise]),
      )
    : null;
  const ids: string[] = parts
    ? Object.keys(parts).sort()
    : [...b.journalIds].sort();
  const single = ids.length === 1;
  check(
    !parts || ids.length === b.portions.length,
    "DUPLICATE_ALLOCATION",
    422,
  );
  const rows = await db.all(
    `select j.id,j.amount,j.available,l.loc from bank_remaining j join journal l on l.id=j.id
where j.id::text=any($1) and j.direction=$2 and j.account=$3 and j.rail=$4 and j.reversal_of is null
and not exists(select from bank_candidates c left join bank_reviews r on r.row_id=c.row_id where c.journal_id=j.id and r.row_id is null)`,
    ids,
    row.direction,
    row.account,
    row.rail,
  );
  check(rows.length === ids.length, "SETTLEMENT_MISMATCH");
  let gross = 0n,
    split = false;
  for (const j of rows) {
    const amount = parts ? BigInt(parts[j.id]) : BigInt(j.amount);
    check(amount <= BigInt(j.available), "SETTLEMENT_MISMATCH");
    if (amount < BigInt(j.amount)) split = true;
    gross += amount;
  }
  check(!single || fee > 0 || split, "BANK_MATCH_REQUIRED");
  check(
    gross + (row.direction === "IN" ? -BigInt(fee) : BigInt(fee)) ===
      BigInt(row.amountPaise),
    "SETTLEMENT_MISMATCH",
  );
  await db.all(
    "insert into bank_reviews(row_id,journal_id,members,reviewer,reason,fee,portions) values($1,$2,$3,$4,$5,$6,$7)",
    row.id,
    single ? ids[0] : null,
    single ? [] : ids,
    uid,
    b.reason,
    fee,
    parts,
  );
  if (fee) {
    const source = "BANKFEE:" + row.id;
    await db.post(
      (rows.every((j) => j.loc === rows[0].loc) ? rows[0].loc : null) ??
        "bank/" + row.account,
      source,
      "BankFees",
      "Bank",
      fee,
    );
    await db.all(
      "insert into bank_fees select $1,id from journal where source=$2 and debit='BankFees' and credit='Bank'",
      row.id,
      source,
    );
  }
  return { id: row.id, version: 2 };
}
