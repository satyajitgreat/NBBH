import { check, uuid, type DB } from "./core.js";

export async function attributionData(db: DB) {
  const { one, all } = db;
  const sources =
    await all(`select id::text,reference,version,loc,payee,proof,at,source,amount::float8 "amountPaise",
 assigned::float8 "assignedPaise",remaining::float8 "remainingPaise",plan from expense_pool order by at desc,id`);
  return {
    watermark: (await one("select coalesce(max(id),0)::text n from journal")).n,
    schools: (await all("select id from events order by id")).map((x) => x.id),
    unallocatedPaise: sources.reduce((sum, x) => sum + x.remainingPaise, 0),
    sources,
    estimates: await all(
      'select id::text,source,loc,amount::float8 "amountPaise",assigned from school_estimates where amount>0 order by at desc',
    ),
    bills:
      await all(`select c.id,c.reference,c.maker,c.reason,c.payee,c.proof,c.amount::float8 "amountPaise",r.reviewer,r.reason decision,
 1+(r.approved is not null)::int version,r.journal_id::text "journalId",
 case when r.approved then 'POSTED' when not r.approved then 'DECLINED' else 'PENDING' end state
 from cost_vouchers c left join voucher_reviews r on r.voucher=c.id order by c.created desc`),
    purchases:
      await all(`select id,reference,sku,publisher,destination,received,units,unit_cost::float8 "ratePaise",credits::float8 "creditsPaise",
 goods::float8 "goodsPaise",charges::float8 "chargesPaise",landed::float8 "landedPaise",matched from landed_goods order by reference,sku`),
    credits:
      await all(`select purchase,reference,publisher,sku,units,verified,source,amount::float8 "amountPaise",inventory::float8 "inventoryPaise"
 from credited_goods order by verified desc`),
    plans:
      await all(`select p.id,p.reference,p.maker,p.reason,p.category,p.basis,p.source_amount::float8 "amountPaise",p.created,p.revision,
 p.journal_id::text "journalId",r.reviewer,r.reason decision,r.reviewed,1+(r.approved is not null)::int version,
 case when r.approved is null then 'PENDING' when not r.approved then 'DECLINED' when e.id=p.id then 'ACTIVE' else 'SUPERSEDED' end state,
 coalesce((select json_agg(json_build_object('kind',l.kind,'target',coalesce(l.purchase::text,l.event),'estimate',l.estimate::text,
 'amountPaise',l.amount,'units',l.units,'goodsPaise',l.goods,'changed',l.purchase is not null and (l.units,l.goods) is distinct from (g.units,g.goods)) order by l.position)
 from cost_parts l left join landed_goods g on g.id=l.purchase where l.plan=p.id),'[]') lines
 from cost_plans p left join cost_reviews r on r.plan=p.id left join effective_costs e on e.journal_id=p.journal_id order by p.created desc`),
  };
}

// Largest remainders receive spare paise. Ties use purchase ID, independent of UI ordering.
function distribute(total: number, lines: any[], basis: string) {
  const weights = lines.map((x) =>
    BigInt(basis === "UNITS" ? x.units : x.goodsPaise),
  );
  check(
    weights.every((n) => n > 0n),
    "INVALID_WEIGHT",
    422,
  );
  const sum = weights.reduce((a, b) => a + b, 0n);
  const rows = weights.map((w, i) => {
    const product = BigInt(total) * w;
    lines[i].amountPaise = Number(product / sum);
    return { i, r: product % sum };
  });
  const left = total - lines.reduce((n, x) => n + x.amountPaise, 0);
  rows.sort((a, b) =>
    a.r === b.r
      ? lines[a.i].target < lines[b.i].target
        ? -1
        : 1
      : a.r > b.r
        ? -1
        : 1,
  );
  for (const row of rows.slice(0, left)) lines[row.i].amountPaise++;
}
async function source(db: DB, id: string, v: number) {
  await db.one(
    "select pg_advisory_xact_lock(hashtext($1))",
    "correction:" + id,
  );
  const row = await db.one("select * from expense_pool where id::text=$1", id);
  check(row && row.version === v, "STALE_VERSION", 412);
  return row;
}
async function validate(
  db: DB,
  journal: string,
  lines: any[],
  basis: string,
  total: number,
  review: boolean,
) {
  const targets = new Set(),
    estimates = new Set();
  const landed = lines.filter((x) => x.kind === "LANDED");
  check(
    basis === "MANUAL" || (lines.length > 0 && landed.length === lines.length),
    "INVALID_BASIS",
    422,
  );
  if (landed.length) {
    await db.all(
      "select id from procurement where id::text=any($1) order by id for update",
      landed.map((x) => x.target),
    );
    await db.all(
      "select id from publishers where id in (select publisher from procurement where id::text=any($1)) order by id for update",
      landed.map((x) => x.target),
    );
  }
  for (const x of lines) {
    const key = x.kind + ":" + x.target;
    check(!targets.has(key), "DUPLICATE_TARGET", 422);
    targets.add(key);
    if (x.kind === "LANDED") {
      const g = await db.one(
        "select units,goods::float8 goods from landed_goods where id::text=$1",
        x.target,
      );
      check(g && g.units > 0, "NO_RETAINED_GOODS");
      if (review)
        check(
          x.units === g.units && x.goodsPaise === g.goods,
          "STALE_COST_BASIS",
          412,
        );
      x.units = g.units;
      x.goodsPaise = g.goods;
    } else
      check(
        await db.one("select id from events where id=$1", x.target),
        "UNKNOWN_SCHOOL",
        422,
      );
    if (x.estimate) {
      check(
        x.kind === "DIRECT" && !estimates.has(x.estimate),
        "INVALID_ESTIMATE",
        422,
      );
      estimates.add(x.estimate);
      check(
        await db.one(
          `select from school_estimates where id::text=$1 and loc=$2 and amount>0
   and not exists(select from current_parts where estimate::text=$1 and journal_id::text<>$3)`,
          x.estimate,
          x.target,
          journal,
        ),
        "ESTIMATE_UNAVAILABLE",
      );
    }
  }
  if (basis !== "MANUAL" && !review) {
    check(
      lines.every((x) => x.amountPaise === undefined),
      "WEIGHTED_AMOUNT_FORBIDDEN",
      422,
    );
    distribute(total, lines, basis);
  }
  check(
    lines.every(
      (x) => Number.isSafeInteger(x.amountPaise) && x.amountPaise > 0,
    ),
    "INVALID_COST_SHARE",
    422,
  );
  const sum = lines.reduce((n, x) => n + x.amountPaise, 0);
  check(
    sum <= total && (basis === "MANUAL" || sum === total),
    "OVERALLOCATED_COST",
    422,
  );
}

export async function attribution(
  db: DB,
  op: string,
  a: any,
  b: any,
  id: string,
  v: number,
) {
  const { one, all } = db;
  if (op === "attributionDesk") return attributionData(db);
  if (op === "addCostBill") {
    check(
      !(await one(
        "select from expense_proofs where proof=$1",
        b.proof.toUpperCase(),
      )),
      "EXPENSE_ALREADY_BOOKED",
    );
    return one(
      "insert into cost_vouchers(id,reference,payee,proof,amount,reason,maker) values($1,$2,$3,$4,$5,$6,$7) returning id,1 version",
      uuid(),
      b.reference.toUpperCase(),
      b.payee,
      b.proof.toUpperCase(),
      b.amountPaise,
      b.reason,
      a.uid,
    );
  }
  if (op === "reviewCostBill") {
    const row = await one(
      "select * from cost_vouchers where id=$1 for update",
      id,
    );
    check(
      row &&
        v === 1 &&
        !(await one("select from voucher_reviews where voucher=$1", id)),
      "STALE_VERSION",
      412,
    );
    check(row.maker !== a.uid, "INDEPENDENT_REVIEW", 403);
    const j = b.approve
      ? await one(
          "insert into journal(loc,source,debit,credit,amount) values('overhead',$1,'Expense','Accrued',$2) returning id",
          "COSTBILL:" + row.id,
          row.amount,
        )
      : null;
    await all(
      "insert into voucher_reviews(voucher,approved,reviewer,reason,journal_id) values($1,$2,$3,$4,$5)",
      id,
      b.approve,
      a.uid,
      b.reason,
      j?.id ?? null,
    );
    return { id, version: 2 };
  }
  await one("select pg_advisory_xact_lock(53001,1)");
  if (op === "proposeCostPlan") {
    const row = await source(db, id, v);
    check(
      Number(row.amount) > 0 && (b.lines.length || row.plan),
      "EMPTY_ALLOCATION",
      422,
    );
    // Normalize purchase UUIDs before duplicate detection and tie breaking.
    // Direct school identifiers remain case sensitive.
    for (const line of b.lines)
      if (line.kind === "LANDED") line.target = line.target.toLowerCase();
    await validate(db, id, b.lines, b.basis, Number(row.amount), false);
    const plan = uuid();
    await all(
      "insert into cost_plans(id,journal_id,reference,maker,reason,revision,category,basis,source_amount) values($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      plan,
      id,
      b.reference.toUpperCase(),
      a.uid,
      b.reason,
      v,
      b.category,
      b.basis,
      row.amount,
    );
    for (const [i, x] of b.lines.entries())
      await all(
        "insert into cost_parts values($1,$2,$3,$4,$5,$6,$7,$8,$9)",
        plan,
        i,
        x.kind,
        x.kind === "LANDED" ? x.target : null,
        x.kind === "LANDED" ? null : x.target,
        x.estimate,
        x.units,
        x.goodsPaise,
        x.amountPaise,
      );
    return { id: plan, version: 1 };
  }
  const p = await one("select * from cost_plans where id=$1 for update", id);
  check(
    p && v === 1 && !(await one("select from cost_reviews where plan=$1", id)),
    "STALE_VERSION",
    412,
  );
  check(p.maker !== a.uid, "INDEPENDENT_REVIEW", 403);
  if (b.approve) {
    const row = await source(db, p.journal_id, p.revision);
    check(row.amount === p.source_amount, "STALE_COST_BASIS", 412);
    const lines = await all(
      `select kind,coalesce(purchase::text,event) target,estimate::text,units,goods::float8 "goodsPaise",amount::float8 "amountPaise" from cost_parts where plan=$1 order by position`,
      id,
    );
    await validate(db, p.journal_id, lines, p.basis, Number(row.amount), true);
  }
  await all(
    "insert into cost_reviews(plan,reviewer,approved,reason) values($1,$2,$3,$4)",
    id,
    a.uid,
    b.approve,
    b.reason,
  );
  return { id, version: 2 };
}
