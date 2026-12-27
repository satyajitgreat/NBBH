import { invoiceTarget } from "./invoiceAdvances.js";
import { guideHealth } from "./taskGuide.js";
import { check, digest, uuid, type DB } from "./core.js";
import { checkCredit } from "./trade.js";
import {
  controlRow,
  type ControlRow,
} from "../../packages/contracts/control.js";

export async function controls(
  db: DB,
  op: string,
  uid: string,
  b: any,
  id: string,
) {
  const { one, all } = db;
  if (op === "requestSweep") return { id: uuid(), version: 1 };
  if (op === "controlDesk") {
    const rules = await all("select * from planning_rules order by id desc");
    const worker =
      await one(`select w.heartbeat,w.completed,w.interval_seconds,w.processed,w.proposals,
      (w.heartbeat is null or w.heartbeat<clock_timestamp()-interval '45 seconds') stale,
      (select count(*)::int from planning_failures where w.completed is null or failed>w.completed) failures,
      (select coalesce(jsonb_agg(f order by f.failed desc),'[]') from
       (select code,failed,oldest::text,backlog from planning_failures order by id desc limit 10)f) history,
      q.pending,q.lag
      from (select count(*)::int pending,coalesce(greatest(0,extract(epoch from clock_timestamp()-min(at)))::int,0) lag
      from outbox where done is null)q left join planning_worker w on true`);
    const parties = await all(
      "select * from party_directory order by kind,code",
    );
    const batches = await all(
      "select b.*,r.reviewer,r.approved,r.decision from control_batches b left join control_reviews r on b.id=r.batch order by r.approved is null desc,b.created desc",
    );
    const balances = await all(
      "select reference,kind,code,loc,initial,amount,balance,revision from opening_due order by reference",
    );
    const alerts =
      await all(`with events as (select id,actor,op,at,outcome,count(*) over(partition by actor,op order by at range between interval '10 minutes' preceding and current row)::int attempts
   from audit where outcome in ('DENIED','INCIDENT'))
   select e.*,case when outcome='INCIDENT' or attempts>=5 then 'HIGH' else 'REVIEW' end priority from events e
   where not exists(select from security_reviews where event_id=e.id)
   order by outcome='INCIDENT' desc,attempts>=5 desc,at desc limit 200`);
    // Use issued units rather than loose movements so sealed sets and guest
    // releases stay at their selling site. The current partial week is excluded.
    const forecast =
      await all(`with cutoff as (select (now() at time zone 'Asia/Kolkata')::date today), periods as (
    select i.loc,h.sku,h.units,((today-(h.at at time zone 'Asia/Kolkata')::date-1)/7)::int week
    from cost_history h join invoices i on i.id=h.invoice cross join cutoff
    where h.units>0 and (h.at at time zone 'Asia/Kolkata')::date between today-168 and today-1
  ), series as (
    select loc,sku,week,sum(units)::int units from periods group by loc,sku,week
  ), demand as (
    select loc,sku,coalesce(sum(units) filter(where week<4),0)::int recent,
     coalesce(sum(units) filter(where week between 4 and 7),0)::int prior,
     coalesce(sum(units) filter(where week between 8 and 11),0)::int earlier
    from series group by loc,sku
  ), ranked as (
    select d.*,ceil((3*recent+2*prior+earlier)/6.0)::int forecast,coalesce(units-held,0) as free
    from demand d left join stock using(loc,sku) order by forecast desc,sku,loc limit 500
  )
  select r.*,array(select coalesce(s.units,0) from generate_series(23,0,-1) w
   left join series s on s.loc=r.loc and s.sku=r.sku and s.week=w order by w desc) weeks from ranked r order by forecast desc,sku,loc`);
    const funds = await all(
      "select reference,kind,code,loc,revision,amount,delta from current_treasury_openings",
    );
    return {
      parties,
      batches,
      balances,
      settlements: await all(
        "select reference,item,amount,cancellation,matched from opening_settlements order by item,reference",
      ),
      corrections: await all(
        "select reference,item,amount,revision,delta,recorded from opening_revisions order by item,revision",
      ),
      alerts,
      forecast,
      funds,
      worker,
      advances: await all(
        "select * from legacy_advance_entries order by recorded desc",
      ),
      guide: guideHealth(),
      rules,
      windows: await all(
        "select reference,loc,starts::text,days,late,recorded from counter_windows order by loc,starts desc",
      ),
    };
  }
  if (op === "reviewAlert") {
    check(/^\d{1,18}$/.test(id), "INVALID_ALERT", 422);
    check(
      await one(
        "insert into security_reviews select id,$2,$3,now() from audit where id=$1 and outcome in ('DENIED','INCIDENT') and actor is distinct from $2 on conflict do nothing returning event_id",
        id,
        uid,
        b.reason,
      ),
      "INDEPENDENT_REVIEW",
    );
    return { id, version: 2 };
  }
  if (op === "proposeBatch") {
    id = uuid();
    const keys = b.rows.map((x: ControlRow) =>
      "reference" in x ? x.reference.toUpperCase() : x.kind + ":" + x.code,
    );
    check(new Set(keys).size === keys.length, "DUPLICATE_ROWS", 422);
    const funds = b.rows
      .filter((x: any) => ["CASH", "BANK"].includes(x.kind))
      .map((x: any) => x.kind + ":" + x.code.toUpperCase());
    check(new Set(funds).size === funds.length, "DUPLICATE_ACCOUNT", 422);
    const json = JSON.stringify(b.rows);
    await all(
      "insert into control_batches(id,reference,maker,reason,payload,fingerprint) values($1,$2,$3,$4,$5,$6)",
      id,
      b.reference,
      uid,
      b.reason,
      json,
      digest(json),
    );
    return { id, version: 1 };
  }
  const batch = await one(
    "select * from control_batches where id=$1 for update",
    id,
  );
  check(batch && batch.fingerprint === b.fingerprint, "STALE_BATCH", 412);
  check(batch.maker !== uid, "INDEPENDENT_REVIEW", 403);
  check(
    await one(
      "insert into control_reviews(batch,reviewer,approved,decision) values($1,$2,$3,$4) on conflict do nothing returning batch",
      id,
      uid,
      b.approve,
      b.reason,
    ),
    "ALREADY_REVIEWED",
  );
  if (b.approve) {
    await one("select pg_advisory_xact_lock(936,1)");
    if (batch.payload.some((x: ControlRow) => x.kind === "VOID_PAYMENT"))
      await one("select pg_advisory_xact_lock(50050,1)");
    if (
      batch.payload.some((x: ControlRow) =>
        ["PLAN", "CATEGORY", "END_PLAN"].includes(x.kind),
      )
    )
      await one("select pg_advisory_xact_lock(87002)");
    for (const row of batch.payload)
      await applyRow(db, id, controlRow.parse(row));
  }
  return { id, version: 2 };
}

async function applyRow(db: DB, batch: string, x: ControlRow) {
  const { one, all, post, move } = db;
  if (x.kind === "WINDOW") {
    check(
      await one(
        "select from users where loc=$1 and role='CASHIER'",
        x.location,
      ),
      "INVALID_LOCATION",
    );
    check(
      await one(
        `insert into counter_windows(reference,batch,loc,starts,days,late)
      select $1,$2,$3,$4::date,$5,$6 where $4::date>=(clock_timestamp() at time zone 'Asia/Kolkata')::date
      on conflict do nothing returning reference`,
        x.reference.toUpperCase(),
        batch,
        x.location,
        x.starts,
        x.days,
        x.late,
      ),
      "CHECK_WINDOW",
      422,
    );
    return;
  }
  if (x.kind === "END_PLAN") {
    check(
      await one(
        "insert into retired_rules(rule,batch,reference) select id,$1,$2 from planning_rules where reference=$3 and state in ('ACTIVE','SCHEDULED') on conflict do nothing returning rule",
        batch,
        x.reference.toUpperCase(),
        x.item.toUpperCase(),
      ),
      "CHECK_RULE",
    );
    return;
  }
  if ("threshold" in x) {
    check(
      await one("select from users where loc=$1 and role<>'GUEST'", x.location),
      "INVALID_LOCATION",
    );
    check(
      x.threshold <= x.target &&
        x.starts <= x.ends &&
        x.neededBy >= x.starts &&
        (await one(
          "select 1 where $1::date>=(now() at time zone 'Asia/Kolkata')::date and $2::date>=greatest($4::date,(now() at time zone 'Asia/Kolkata')::date)+$3::int",
          x.ends,
          x.neededBy,
          x.leadDays,
          x.starts,
        )),
      "CHECK_RULE",
      422,
    );
    check(
      !(await one(
        "select from planning_rules where state<>'RETIRED' and (loc,kind,code)=($1,$2,$3) and starts<=$4::date and ends>=$5::date",
        x.location,
        x.kind,
        x.code,
        x.ends,
        x.starts,
      )),
      "RULE_OVERLAP",
    );
    check(
      !x.preferred ||
        (await one("select from publishers where id=$1", x.preferred)),
      "UNKNOWN_PUBLISHER",
    );
    if (x.kind === "PLAN") {
      check(
        await one("select from products where sku=$1", x.code),
        "UNKNOWN_SKU",
        422,
      );
      await all(
        "insert into policy(loc,sku,origin) values($1,$2,'SEASONAL') on conflict do nothing",
        x.location,
        x.code,
      );
    } else
      check(
        await one("select from products where category=$1", x.code),
        "INVALID_CATEGORY",
      );
    await all(
      `insert into seasonal_rules(batch,reference,kind,loc,code,starts,ends,needed_by,threshold,target,pack,minimum_order,protected,source,lead_days,ceiling,preferred)
    values($1,$2,$3,$4,$5,$6,$7,(($8::date+1)::timestamp at time zone 'Asia/Kolkata')-interval '1 millisecond',$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      batch,
      x.reference.toUpperCase(),
      x.kind,
      x.location,
      x.code,
      x.starts,
      x.ends,
      x.neededBy,
      x.threshold,
      x.target,
      x.pack,
      x.minimum,
      x.protected,
      x.source,
      x.leadDays,
      x.ceilingPaise,
      x.preferred || null,
    );
    return;
  }
  if (x.kind === "CUSTOMER" || x.kind === "SUPPLIER") {
    const p = await one(
      "select * from party_directory where code=$1 and kind=$2",
      x.code,
      x.kind,
    );
    check((p?.revision ?? 0) === x.revision, "STALE_PARTY", 412);
    if (x.kind === "SUPPLIER") {
      if (!p) await all("insert into publishers(id) values($1)", x.code);
    } else {
      check(!p || p.segment === x.segment, "SEGMENT_CHANGE");
      if (!p)
        await all(
          "insert into debtors(id,kind,credit_limit) values($1,$2,$3)",
          x.code,
          x.segment,
          x.limitPaise,
        );
      else
        await all(
          "update debtors set credit_limit=$2 where id=$1",
          x.code,
          x.limitPaise,
        );
      await checkCredit(db, x.code, 0n);
    }
    await all(
      "insert into party_history values($1,$2,$3,$4,$5,$6)",
      x.kind,
      x.code,
      x.revision + 1,
      batch,
      x.label,
      x.contact,
    );
    return;
  }
  check(
    !(await one(
      "select from opening_document_ids where ref=upper($1)",
      x.reference,
    )),
    "PROOF_USED",
  );
  if (x.kind === "APPLY_INVOICE") {
    const source = await one(
      "select * from legacy_advance_balances where reference=$1",
      x.advance,
    );
    check(source && !source.cancellation, "CHECK_ADVANCE");
    check(BigInt(source.balance) >= BigInt(x.amountPaise), "OVER_SETTLEMENT");
    const target = await invoiceTarget(
      db,
      batch,
      source,
      x.item,
      x.amountPaise,
    );
    await all(
      `insert into advance_applications(reference,batch,advance,trade_id,purchase_id,amount)
      values($1,$2,$3,$4,$5,$6)`,
      x.reference,
      batch,
      x.advance,
      target.tradeId,
      target.purchaseId,
      x.amountPaise,
    );
    await post(
      source.loc,
      "ADVANCE:" + x.reference,
      target.tradeId ? "CustomerDeposit" : "Payable",
      target.tradeId ? "Receivable" : "SupplierPrepayment",
      x.amountPaise,
    );
    return;
  }
  if (x.kind === "APPLY_ADVANCE" || x.kind === "VOID_ADVANCE") {
    const reversing = x.kind === "VOID_ADVANCE";
    const e = await one(
      "select * from legacy_advance_entries where reference=$1",
      reversing ? x.item : x.advance,
    );
    check(e && !e.cancellation, "CHECK_ADVANCE");
    if (reversing) {
      check(
        Number(e.amount) === x.amountPaise &&
          (e.item || Number(e.balance) === x.amountPaise),
        "CHECK_ADVANCE",
      );
      if (e.kind === "APPLY_INVOICE")
        await invoiceTarget(db, batch, e, e.item, x.amountPaise, true);
      if (e.credit === "Receivable")
        await checkCredit(db, e.code, BigInt(x.amountPaise));
      await all(
        "insert into advance_reversals(reference,batch,advance,application) values($1,$2,$3,$4)",
        x.reference,
        batch,
        e.item ? null : x.item,
        e.item ? x.item : null,
      );
      await post(
        e.loc,
        "ADVVOID:" + x.reference,
        e.credit,
        e.debit,
        x.amountPaise,
      );
      return;
    }
    const due = await one(
      "select * from opening_due where reference=$1",
      x.item,
    );
    const ar = e.kind === "CUSTOMER_ADVANCE";
    check(
      !e.item &&
        due &&
        due.kind === (ar ? "AR" : "AP") &&
        due.code === e.code &&
        due.loc === e.loc,
      "ADVANCE_MISMATCH",
    );
    check(
      BigInt(due.balance) >= BigInt(x.amountPaise) &&
        BigInt(e.balance) >= BigInt(x.amountPaise),
      "OVER_SETTLEMENT",
    );
    await all(
      "insert into advance_applications(reference,batch,advance,item,amount) values($1,$2,$3,$4,$5)",
      x.reference,
      batch,
      x.advance,
      x.item,
      x.amountPaise,
    );
    await post(
      e.loc,
      "ADVANCE:" + x.reference,
      ar ? "CustomerDeposit" : "Payable",
      ar ? "Receivable" : "SupplierPrepayment",
      x.amountPaise,
    );
    return;
  }
  if (x.kind === "REVISE_DUE") {
    const due = await one(
      "select * from opening_due where reference=$1",
      x.item,
    );
    check(due && due.revision === x.revision, "STALE_OPENING", 412);
    const delta = x.amountPaise - Number(due.amount);
    check(
      delta !== 0 && Number(due.balance) + delta >= 0,
      "CHECK_REVISED_BALANCE",
    );
    if (due.kind === "AR" && delta > 0)
      await checkCredit(db, due.code, BigInt(delta));
    check(
      await one(
        "insert into opening_revisions(reference,batch,item,revision,amount,delta) values($1,$2,$3,$4,$5,$6) on conflict do nothing returning reference",
        x.reference,
        batch,
        x.item,
        x.revision + 1,
        x.amountPaise,
        delta,
      ),
      "PROOF_USED",
    );
    const account = due.kind === "AR" ? "Receivable" : "Payable";
    const debit = (due.kind === "AR") === delta > 0;
    await post(
      due.loc,
      "OPENREV:" + x.reference,
      debit ? account : "Opening",
      debit ? "Opening" : account,
      Math.abs(delta),
    );
    return;
  }
  if (x.kind === "VOID_PAYMENT") {
    const p = await one(
      "select s.*,d.loc,d.kind,d.code from opening_settlements s join opening_due d on d.reference=s.item where s.reference=$1",
      x.item,
    );
    check(
      p && !p.cancellation && Number(p.amount) === x.amountPaise,
      "CHECK_OPENING_PAYMENT",
    );
    check(!p.matched, "UNMATCH_FIRST");
    if (p.kind === "AR") await checkCredit(db, p.code, BigInt(p.amount));
    const adjustment = await one(
      "insert into journal(loc,source,debit,credit,amount) select loc,$2,credit,debit,amount from journal where id=$1 returning id",
      p.journal_id,
      "OPENVOID:" + x.reference,
    );
    await all(
      "insert into opening_payment_voids(reference,batch,payment,original,adjustment) values($1,$2,$3,$4,$5)",
      x.reference,
      batch,
      x.item,
      p.journal_id,
      adjustment.id,
    );
    return;
  }
  if (x.kind === "PAYMENT") {
    const due = await one(
      "select * from opening_due where reference=$1",
      x.item,
    );
    check(
      due && BigInt(due.balance) >= BigInt(x.amountPaise),
      "OVER_SETTLEMENT",
    );
    await all(
      "insert into opening_payments values($1,$2,$3,$4)",
      x.reference,
      batch,
      x.item,
      x.amountPaise,
    );
    await post(
      due.loc,
      "OPENPAY:" + x.reference,
      due.kind === "AR" ? "Bank" : "Payable",
      due.kind === "AR" ? "Receivable" : "Bank",
      x.amountPaise,
    );
    return;
  }
  check(
    await one("select from users where loc=$1 and role<>'GUEST'", x.location),
    "INVALID_LOCATION",
  );
  if (x.kind === "CASH" || x.kind === "BANK") {
    const code = x.code.toUpperCase(),
      ref = x.reference.toUpperCase();
    const prior = await one(
      "select * from current_treasury_openings where kind=$1 and code=$2",
      x.kind,
      code,
    );
    check(
      (prior?.revision ?? 0) === x.revision &&
        (!prior || prior.loc === x.location),
      "STALE_FUND",
    );
    const delta = x.amountPaise - Number(prior?.amount ?? 0);
    check(delta !== 0, "NO_CHANGE", 422);
    check(
      await one(
        "insert into treasury_openings(reference,batch,loc,kind,code,revision,amount,delta) values($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing returning reference",
        ref,
        batch,
        x.location,
        x.kind,
        code,
        x.revision + 1,
        x.amountPaise,
        delta,
      ),
      "PROOF_USED",
    );
    const ledger = x.kind === "CASH" ? "Cash" : "Bank";
    await post(
      x.location,
      "OPENFUND:" + ref,
      delta > 0 ? ledger : "Opening",
      delta > 0 ? "Opening" : ledger,
      Math.abs(delta),
    );
    return;
  }
  if (x.kind === "CUSTOMER_ADVANCE" || x.kind === "SUPPLIER_ADVANCE") {
    const customer = x.kind === "CUSTOMER_ADVANCE";
    check(
      await one(
        customer
          ? "select from debtors where id=$1"
          : "select from publishers where id=$1",
        x.code,
      ),
      customer ? "UNKNOWN_CUSTOMER" : "UNKNOWN_SUPPLIER",
    );
    await all(
      "insert into legacy_advances(reference,batch,kind,code,loc,amount) values($1,$2,$3,$4,$5,$6)",
      x.reference,
      batch,
      x.kind,
      x.code,
      x.location,
      x.amountPaise,
    );
    await post(
      x.location,
      "ADVANCE:" + x.reference,
      customer ? "Opening" : "SupplierPrepayment",
      customer ? "CustomerDeposit" : "Opening",
      x.amountPaise,
    );
    return;
  }
  const source = "OPENITEM:" + x.reference;
  if (x.kind === "STOCK") {
    const p = await one(
      "select cost from products where sku=$1 for update",
      x.code,
    );
    check(
      p?.cost != null &&
        BigInt(p.cost) * BigInt(x.quantity) === BigInt(x.amountPaise),
      "OPENING_COST_MISMATCH",
    );
    check(
      !(await one(
        "select from stock where loc=$1 and sku=$2 union all select from moves where loc=$1 and sku=$2",
        x.location,
        x.code,
      )),
      "EXISTING_STOCK",
    );
    check(
      await one(
        "insert into stock(loc,sku) values($1,$2) on conflict do nothing returning sku",
        x.location,
        x.code,
      ),
      "EXISTING_STOCK",
    );
    await move(x.location, x.code, x.quantity, 0, source);
  } else if (x.kind === "AR") {
    check(
      await one("select from debtors where id=$1 for update", x.code),
      "UNKNOWN_CUSTOMER",
    );
    await checkCredit(db, x.code, BigInt(x.amountPaise));
  } else
    check(
      await one("select from publishers where id=$1", x.code),
      "UNKNOWN_SUPPLIER",
    );
  await all(
    "insert into opening_items values($1,$2,$3,$4,$5,$6,$7)",
    x.reference,
    batch,
    x.kind,
    x.code,
    x.location,
    x.kind === "STOCK" ? x.quantity : null,
    x.amountPaise,
  );
  await post(
    x.location,
    source,
    x.kind === "AR" ? "Receivable" : x.kind === "AP" ? "Opening" : "Inventory",
    x.kind === "AP" ? "Payable" : "Opening",
    x.amountPaise,
  );
}
