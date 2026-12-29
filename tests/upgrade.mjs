import { test } from "node:test";
import assert from "node:assert/strict";
import { migrationPlan } from "../database/migrations.mjs";
import { target } from "../database/target.mjs";
import pg from "pg";

test("upgrade requests fresh consent only for unreserved requests and preserves posted value", async () => {
  assert.equal(process.env.APP_ENV, "test");
  const plan = migrationPlan([]);
  const db = new pg.Client(target().config);
  await db.connect();
  let applied = 0;
  const migrate = async (n) => {
    assert.equal(n, applied + 1);
    await db.query(plan[applied].sql);
    applied++;
  };
  try {
    await db.query(
      "begin; create schema upgrade_fixture; set local search_path to upgrade_fixture",
    );
    await migrate(1);
    await migrate(2);
    await db.query(`insert into events(id) values ('A');
      insert into orders(id,event,state,version,detail,claimant,deadline)
      select gen_random_uuid(),'A',s,2,'{"totalPaise":70000,"items":[]}'::jsonb,'reviewer',now()
      from unnest(array['SUBMITTED','IN_REVIEW','APPROVED','FUNDED']) s;
      insert into journal(source,debit,credit,amount) values ('fixture','cash','sale',70000)`);
    await migrate(3);
    await migrate(4);
    await migrate(5);
    await migrate(6);
    await migrate(7);
    await migrate(8);
    await migrate(9);
    for (const n of [10,11,12,13]) await migrate(n);
    for(const n of [14,15,16])await migrate(n);
    await db.query("insert into imports values(gen_random_uuid(),'maker','digest','source','[]',null)");
    for(const n of [17,18,19,20,21,22,23,24,25,26,27,28])await migrate(n);
    await migrate(29);
    await migrate(30);
    // A historic supplier price may differ from today's product cost.
    await db.query(`
      insert into users(uid,role,loc,device,password) values ('owner','ADMIN','A','legacy','unused'),
        ('other','ADMIN','A','review','unused'), ('sender','WAREHOUSE','A','store','unused');
      insert into publishers values('P98');
      insert into products(sku,title,price,cost,publisher) values('BK98','Legacy title',9800,6900,'P98');
      insert into procurement(id,reference,sku,publisher,destination,expected_at,creator,approver,
        quantity,unit_cost,received,matched_at,invoiced,invoice_cost)
        values(gen_random_uuid(),'LEGACY98','BK98','P98','A',now(),'owner','other',3,6400,3,now(),3,6400);
      update procurement set invoice='LEGACY-BILL98',invoice_date=current_date,fiscal_year=2026;
      insert into inspection_cases(id,reference,loc,sku,quantity,cost,origin,reported_by,reason)
        values(gen_random_uuid(),'CLAIM98','A','BK98',2,6400,'LOOSE','sender','Legacy inspection');
      insert into inspection_decisions(case_id,reviewer,outcome,purchase_line,reason)
        select c.id,'owner','RETURN',p.id,'Legacy return' from inspection_cases c cross join procurement p;
      insert into publisher_dispatches(case_id,reference,sender) select id,'DISPATCH98','sender' from inspection_cases;
      insert into publisher_credits(case_id,publisher,reference,amount,verified_by,reason,units)
        select id,'P98','NOTE98',6400,'other','Partial legacy credit',1 from inspection_cases;
    `);
    const before=(await db.query("select * from purchase_balances")).rows;
    assert.equal(before[0].balance,"12800");
    await migrate(31);
    await migrate(32);
    await migrate(33);
    await migrate(34);
    await db.query(
      "insert into receipts(id,intent,loc,uid,shift,amount,tender) values(gen_random_uuid(),gen_random_uuid()::text,'A','owner',null,5000,6000)",
    );
    await migrate(35);
    await db.query(`insert into bags(id,loc,items) values ('LEGACY-SEAL','A','[]');
      insert into sealed_transfers(id,bag,reference,origin,destination,sender,expected_at)
        values(gen_random_uuid(),'LEGACY-SEAL','LEGACY-SHIP','A','shop','sender',now())`);
    await migrate(36);
    await migrate(37);
    await db.query("insert into shortages(loc,sku,need) values('upgrade','prior',12)");
    await migrate(38);
    await db.query("insert into products(sku,title,price) values('LEGACYCREDIT','Test credit title',100); insert into trade(id,sku,quantity,invoice,cost,channel) values(gen_random_uuid(),'LEGACYCREDIT',2,200,120,'SCHOOL')");
    await migrate(39);
    await migrate(40);
    await migrate(41);
    await db.query(`insert into work_requests(id,kind,loc,maker,reference,reason,detail,expires)
      select gen_random_uuid(),'QUOTE','A','owner','PRE42','Legacy delivery',jsonb_build_object('lines',lines),now() from trade_totals;
      insert into work_decisions(request_id,version,actor,state,reason,invoice_id)
      select w.id,3,'owner','DELIVERED','legacy-pod',t.id from work_requests w cross join trade t`);
    await migrate(42);
    await db.query(`insert into work_requests(id,kind,loc,maker,reference,reason,detail,expires)
      values(gen_random_uuid(),'QUOTE','shop','owner','HOLD42','Legacy hold',
        '{"channel":"WHOLESALE","debtor":"prior","invoice":200,"lines":[{"skuId":"LEGACYCREDIT","quantity":2}]}',now()+interval '1 day');
      insert into credit_holds(request_id,actor) select id,'owner' from work_requests where reference='HOLD42';
      insert into work_decisions(request_id,version,actor,state,reason)
       select id,3,'owner','RESERVED','Legacy hold' from work_requests where reference='HOLD42'`);
    await migrate(43);
    await db.query(`insert into collections(id,trade_id,kind,amount,reference,proof,creator,verifier)
      select gen_random_uuid(),id,'BANK',10,'Prior-Pmt','receipt','owner','other' from trade`);
    const pre44=await db.query("select id,outstanding from exposure order by id");
    await migrate(44);
    await migrate(45);
    await migrate(46);
    await db.query(`insert into journal(source,debit,credit,amount) values ('LEGACY-BANK','Bank','Receivable',10);
      insert into bank_batches(id,reference,account,maker) values(gen_random_uuid(),'LEGACY','Shop','owner');
      insert into bank_rows(id,batch_id,booked,rail,direction,reference,amount)
        select gen_random_uuid(),id,current_date,'BANK','IN','LEGACY-BANK',10 from bank_batches;
      insert into bank_reviews(row_id,journal_id,reviewer,reason)
        select r.id,j.id,'other','Legacy match' from bank_rows r join journal j on r.reference=j.source`);
    await migrate(47);
    // BK98 now costs 6900. Historical COGS proves it cost 6400 on this sale.
    await db.query(`with i as (insert into invoices(id,intent,loc,uid,total,items)
      values(gen_random_uuid(),'before-48','A','owner',19600,
        '[{"items":[{"skuId":"BK98","quantity":2,"pricePaise":9800,"disposition":"HAND_OVER"}]}]') returning id)
      insert into journal(loc,source,debit,credit,amount) select 'A',id::text,'COGS','Inventory',12800 from i`);
    await migrate(48);
    assert.deepEqual((await db.query("select sku,units,unit_cost,basis from cost_history")).rows,
      [{sku:"BK98",units:2,unit_cost:"6400",basis:"LEGACY_SINGLE_SKU"}]);
    await migrate(49);
    await migrate(50);
    // A fully reversed legacy receipt must never reduce debt again on upgrade.
    await db.query(`insert into debtors(id,credit_limit,kind) values('legacy51',1000,'SCHOOL');
      insert into customer_documents(id,kind,debtor,reference,proof,reason,maker,amount)
       values(gen_random_uuid(),'RECEIPT','legacy51','PMT51','SLIP51','Prior receipt','owner',100);
      insert into customer_splits select d.id,t.id,80 from customer_documents d cross join trade t where d.reference='PMT51';
      insert into customer_reviews(document_id,reviewer,approved,reason)
       select id,'other',true,'Verified' from customer_documents where reference='PMT51';
      insert into customer_actions(id,kind,reference,reason,proof,maker,document_id,amount,lines)
       select gen_random_uuid(),'REVERSE','VOID51','Prior reversal','REV51','owner',id,100,'[]' from customer_documents where reference='PMT51';
      insert into action_reviews(action_id,reviewer,approved,reason)
       select id,'other',true,'Confirmed' from customer_actions where reference='VOID51';
      insert into shifts(id,uid,loc,opening,counted,closed) values(gen_random_uuid(),'owner','A',100,100,now())`);
    await migrate(51);
    await migrate(52);
    await migrate(53);
    await migrate(54);
    await migrate(55);
    await migrate(56);
    const profitBefore = (await db.query("select * from event_cost_results order by loc")).rows;
    await migrate(57);
    await migrate(58);
    await migrate(59);
    await db.query(`insert into trade(id,debtor,channel,reference,sku,quantity,invoice,cost,authority,created_by,confirmed_by)
      values(gen_random_uuid(),'legacy51','ROUTED','OLD-ROUTE','BK98',1,9800,6900,'R98','owner','other');
      insert into trade_lines select id,sku,quantity,invoice,cost from trade where reference='OLD-ROUTE';
      insert into collections(id,trade_id,kind,amount,reference,proof,creator,verifier,publisher,agreement)
      select gen_random_uuid(),id,'SETOFF',4000,'OLD-OFFSET','paper','owner','other','P98','SIGNED98' from trade where reference='OLD-ROUTE';
      insert into collection_reversals(id,collection,reference,proof,amount,maker,reason)
      select gen_random_uuid(),id,'OLD-UNDO','paper',500,'owner','Pending correction' from collections where reference='OLD-OFFSET'`);
    await migrate(60);
    await db.query(`insert into route_terms(id,reference,debtor,authority,representative,methods,publishers,expires,revision,maker,proof,reason)
      values(gen_random_uuid(),'LEGACY60','legacy51','OLD61','Rep61',array['REMIT'],'{}','2099-12-31',1,'owner','PAPER','Old authority');
      insert into route_decisions(proposal,reviewer,approved,decision) select id,'other',true,'Old review' from route_terms`);
    await migrate(61);
    assert.equal((await db.query("select from mapped_route_lines where needs_review and original='P98'")).rowCount,1);
    assert.deepEqual((await db.query("select publisher,amount::int,available::int from route_offsets")).rows,[{publisher:"P98",amount:4000,available:3500}]);
    assert.deepEqual((await db.query("select publisher,remaining::int from route_payables")).rows,[{publisher:"P98",remaining:2900}]);
    assert.equal((await db.query("select from current_route_terms where reference='LEGACY60' and not valid and identity_id is null")).rowCount,1);
    assert.equal((await db.query("select from route_identities")).rowCount,0);
    const {routeCheck}=await import("../dist/apps/api/routeChecks.js");
    const {sql}=await import("../dist/apps/api/core.js");
    const fixture=sql(db);
    const invoice=(await db.query("select id from trade where reference='OLD-ROUTE'")).rows[0].id;
    await db.query("insert into publishers values('P99')");
    const review={invoice,sku:"BK98",publisher:"P98",reference:"HIST61",revision:0,proof:"BILL98",issuer:"Old publisher",issued:"2023-10-01",fingerprint:"8".repeat(64),reason:"Invoice checked"};
    await assert.rejects(routeCheck(fixture,"mapRoutePublisher","owner",{...review,publisher:"P99"}),{code:"RESOLVE_OFFSETS_FIRST"});
    const prop=await routeCheck(fixture,"mapRoutePublisher","owner",review);
    await routeCheck(fixture,"reviewRouteCheck","other",{approve:true,reason:"Verified original",fingerprint:review.fingerprint},prop.id,1);
    assert.equal((await db.query("select from route_payables where not needs_review and publisher='P98' and remaining=2900")).rowCount,1);
    console.log("PASS migrated publisher confirmed from evidence with active portions protected");
    assert.deepEqual((await db.query("select * from event_cost_results order by loc")).rows,profitBefore);
    assert.equal((await db.query("select * from supplier_links")).rowCount,0);
    assert.equal((await db.query("select * from posted_splits where reference='PMT51'")).rowCount,0);
    assert.deepEqual((await db.query("select principal,unused from reversal_totals")).rows,[{principal:"100",unused:"20"}]);
    assert.deepEqual((await db.query("select expected,counted from drawer_control where uid='owner'")).rows,[{expected:"100",counted:"100"}]);
    assert.equal((await db.query("select * from drawer_counts")).rowCount,0);
    assert.deepEqual((await db.query("select account,rail from bank_routes")).rows,[{account:"Shop",rail:"BANK"}]);
    assert.deepEqual((await db.query("select state,members from bank_register")).rows,[{state:"MATCHED",members:[]}]);
    assert.equal((await db.query("select * from bank_claims")).rowCount,1);
    assert.equal((await db.query("select * from bank_open")).rowCount,0);
    assert.equal((await db.query("select * from bank_candidates")).rowCount,0);
    assert.deepEqual((await db.query("select id,outstanding from exposure where reference is distinct from 'OLD-ROUTE' order by id")).rows,pre44.rows);
    assert.equal((await db.query("select reference from customer_bank_refs where reference='PRIOR-PMT'")).rows[0].reference,"PRIOR-PMT");
    const legacy=await db.query("select available,unallocated from credit_picks p join work_requests w on w.id=p.request_id where reference='HOLD42'");
    assert.deepEqual(legacy.rows,[{available:2,unallocated:0}]);
    assert.equal((await db.query("select proof_key from credit_deliveries")).rows[0].proof_key,"LEGACY-POD");
    assert.equal((await db.query("select remaining from credit_remaining l join work_requests w on w.id=l.request_id where reference='PRE42'")).rows[0].remaining,0);
    assert.equal((await db.query("select * from credit_reserved r join work_requests w on w.id=r.request_id where reference='PRE42'")).rowCount,0);
    assert.equal((await db.query("select lines from trade_totals join trade on id=trade_id where sku='LEGACYCREDIT'")).rows[0].lines[0].unitPaise,100);
    await migrate(62);
    await migrate(63);
    await migrate(64);
    await migrate(65);
    await migrate(66);
    await migrate(67);
    await migrate(68);
    assert.equal((await db.query("select * from offline_conflicts")).rowCount,0);
    for(let n=69;n<=plan.length;n++) await migrate(n);
    for (const name of ["offline_escalations","edition_observations","edition_decisions","school_quotation_copies"])
      assert.equal((await db.query("select from " + name)).rowCount,0);
    // A historical bag opening moved two copies out and put one back.
    await db.query(`savepoint bag_test;
      insert into invoices(id,intent,loc,uid,total,items)
      values(gen_random_uuid(),'bag126','A','owner',9800,
       '[{"bagId":"LEGACY-SEAL","items":[{"skuId":"BK98","quantity":1,"disposition":"HAND_OVER"}]}]');
      insert into moves(loc,sku,units,held,source)
       select l,'BK98',n,0,id::text from invoices cross join
        (values ('A#LEGACY-SEAL',-2),('A',1),('B',-2)) v(l,n) where intent='bag126';
      insert into journal(loc,source,debit,credit,amount)
       select 'A',id::text,'Cash','Sales',9800 from invoices where intent='bag126'`);
    assert.deepEqual((await db.query("select d.units,d.moved from delivery_evidence d join invoices i on i.id=d.invoice where i.intent='bag126'")).rows,
      [{units:1,moved:1}]);
    await db.query('rollback to savepoint bag_test');
    assert.equal((await db.query("select * from statement_snapshots")).rowCount,0);
    assert.equal((await db.query('select * from dock_issue_lines')).rowCount,0);
    assert.equal((await db.query("select * from catalogue_entries")).rowCount,0);
    assert.equal((await db.query("select * from publisher_profiles")).rowCount,0);
    assert.equal((await db.query("select * from school_readiness")).rowCount,0);
    assert.equal((await db.query("select id from events where active except select id from family_events")).rowCount,0);
    assert.equal((await db.query("select * from blind_count_drift")).rowCount,0);
    assert.equal((await db.query('select "handoverComplete" as done from physical_control')).rows[0].done,false);
    assert.equal((await db.query("select * from school_route_drift")).rowCount,0);
    assert.equal((await db.query("select * from offline_return_drift")).rowCount,0);
    assert.ok((await db.query("select to_regclass('orders_family_recent') idx")).rows[0].idx);
    assert.equal((await db.query("select count(*)::int total from procurement where school_draft")).rows[0].total,0);
    assert.deepEqual((await db.query("select matched,open_debits,invalid from supplier_bank_control")).rows,
      [{matched:0,open_debits:0,invalid:0}]);
    assert.equal((await db.query("select snapshot->>'need' n from shortage_history where snapshot->>'loc'='upgrade'")).rows[0].n,"12");
    assert.equal((await db.query("select seal_required from sealed_transfers")).rows[0].seal_required,false);
    assert.equal((await db.query("select * from transfer_seal_checks")).rowCount,0);
    assert.equal(String((await db.query("select card from receipts")).rows[0].card), "0");
    assert.deepEqual(
      (await db.query("select seq,kind,amount::text,reference from receipt_tenders")).rows,
      [{ seq: 1, kind: "CASH", amount: "6000", reference: null }],
    );
    assert.deepEqual((await db.query("select * from purchase_balances")).rows,before);
    assert.equal((await db.query("select valuation_cost from procurement")).rows[0].valuation_cost,"6400");
    assert.deepEqual((await db.query("select state,version,credited,rejected from inspection_status")).rows,
      [{state:"DISPATCHED",version:4,credited:1,rejected:null}]);
    assert.equal((await db.query("select * from seal_status")).rowCount,0);
    assert.deepEqual((await db.query("select author,version,original from import_revisions")).rows,
      [{author:"maker",version:1,original:"source"}]);
    const { rows } = await db.query(
      `select state,version,claimant,deadline,detail from orders order by state`,
    );
    assert.deepEqual(
      rows.map((r) => [r.state, r.version]),
      [
        ["APPROVED", 2],
        ["FUNDED", 2],
        ["REVISION_REQUIRED", 3],
        ["REVISION_REQUIRED", 3],
      ],
    );
    for (const r of rows.slice(2)) {
      assert.equal(r.claimant, null);
      assert.equal(r.deadline, null);
      assert.equal(r.detail.previous.totalPaise, 70000);
    }
    assert.equal(
      (await db.query("select * from outbox where op='consentRequired'"))
        .rowCount,
      2,
    );
    assert.equal((await db.query("select * from quote_consents")).rowCount, 0);
    assert.deepEqual((await db.query("select amount from journal order by id")).rows, [
      { amount: "70000" }, { amount: "10" }, { amount: "12800" },
    ]);
    // Two releases on one invoice. The reserved third unit has no cost yet.
    await db.query(`insert into stock(loc,sku,units,held) values('A','BK98',4,1) on conflict do nothing;
      insert into invoices(id,intent,loc,uid,total,items) values(gen_random_uuid(),'part58','A','owner',29400,'[{"items":[{"skuId":"BK98","quantity":3,"disposition":"HAND_OVER"}]}]');
      insert into pos_pickups(invoice,proof_hash,cost) select id,'proof58',20700 from invoices where intent='part58';
      insert into pos_reservations(invoice,line_no,loc,sku,units) select id,1,'A','BK98',3 from invoices where intent='part58';
      insert into pos_releases(invoice,version,proof_hash,source,issued_by,device,items,amount,cost,remaining)
       select id,n,'proof58-'||n,'hand58-'||n,'owner','legacy','[{}]',9800,6900,29400-9800*n from invoices cross join generate_series(1,2)n where intent='part58';
      insert into pos_release_lines select invoice,version,1,1 from pos_releases where source like 'hand58-%';
      insert into moves(loc,sku,units,held,source) select 'A','BK98',-1,-1,source from pos_releases where source like 'hand58-%';
      insert into journal(loc,source,debit,credit,amount) select 'A',source,'Advances','Sales',9800 from pos_releases where source like 'hand58-%';
      insert into journal(loc,source,debit,credit,amount) select 'A',source,'COGS','Inventory',6900 from pos_releases where source like 'hand58-%';`);
    const deliveries=(await db.query("select source,lines from unallocated_sales where source like 'hand58-%' order by source")).rows;
    assert.deepEqual(deliveries,[1,2].map(n=>({source:"hand58-"+n,lines:[{sku:"BK98",units:1}]})));
  } finally {
    await db.query("rollback");
    await db.end();
  }
});
