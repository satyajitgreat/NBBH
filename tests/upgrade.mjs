import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import pg from "pg";

test("upgrade requests fresh consent only for unreserved requests and preserves posted value", async () => {
  assert.equal(process.env.APP_ENV, "test");
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const migrate = (n) =>
    db.query(readFileSync("database/" + String(n).padStart(3,"0") + ".sql", "utf8"));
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
    await migrate(39);
    await migrate(40);
    await migrate(41);
    await migrate(42);
    await migrate(43);
    await migrate(44);
    assert.equal((await db.query("select * from dock_issue_lines")).rowCount,0);
    await migrate(45);
    await migrate(46);
    await migrate(47);
    await migrate(48);
    await migrate(49);
    await migrate(50);
    await migrate(51);
    await migrate(52);
    await migrate(53);
    await migrate(54);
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
    assert.deepEqual((await db.query("select amount from journal")).rows, [
      { amount: "70000" },
    ]);
  } finally {
    await db.query("rollback");
    await db.end();
  }
});
