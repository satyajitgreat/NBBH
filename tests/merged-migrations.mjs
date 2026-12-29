import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import pg from "pg";
import { target } from "../database/target.mjs";

assert.equal(process.env.APP_ENV, "test");
const db = new pg.Client(target().config);
await db.connect();
const name = (n) => String(n).padStart(3, "0") + ".sql";
const migrationCount = readdirSync("database").filter(file => /^\d{3}\.sql$/.test(file)).length;
const read = (n) => readFileSync("database/" + name(n), "utf8").replaceAll("\r\n","\n");
const digest = (n) => createHash("sha256").update(read(n)).digest("hex");
try {
  assert.equal(
    (await db.query("select current_database() db")).rows[0].db,
    "nbbh_test",
  );
  assert.equal(
    (await db.query("select to_regclass('public.migrations') t")).rows[0].t,
    null,
    "Requires a fresh disposable test database",
  );
  // Keep the source boundary and a table that must survive together.
  const histories = {
    school: [42, "dock_loads"],
    erp: [61, "route_checks"],
    shop: [54, "dock_loads"],
    merged: [65, "route_checks"],
    bookshop: [82, "route_checks"],
    local37: [105, "route_checks"],
    payment109: [109, "route_checks"],
    trade38: [38, "trade"],
    opening87: [87, "route_checks"],
    bank46: [46, "bank_reviews"],
    cancel11: [11, "pos_cancellations"],
    commission54: [54, "commission_results"],
    note50: [50, "customer_note_lines"],
    rejection32: [32, "rejection_receipts"],
    credit25: [25, "publisher_credits"],
    delivery41: [41, "work_decisions"],
    holds42: [42, "credit_holds"],
    carry57: [57, "supplier_adjustments"],
    sealed125: [125, "delivery_evidence"],
  };
  for (const [branch, [boundary, marker]] of Object.entries(histories)) {
    const schema = "fixture_" + branch;
    await db.query(
      "create schema " +
        schema +
        "; set search_path to " +
        schema +
        "; create table migrations(name text primary key,hash text)",
    );
    const migrate = () =>
      execFileSync(process.execPath, ["database/run.mjs"], {
        stdio: "pipe",
        env: { ...process.env, PGOPTIONS: "-c search_path=" + schema },
      });
    for (let n = 1; n <= boundary; n++) {
      const file = ["school","shop"].includes(branch) && n >= 39 ? n + (n > 42 ? 63 : 23) : branch==="bookshop" && n>65 ? n+40 : n;
      await db.query(read(file));
      await db.query("insert into migrations values($1,$2)", [
        name(n),
        digest(file),
      ]);
    }
    const oid = async () =>
      (await db.query("select to_regclass($1)::oid id", [marker])).rows[0].id;
    if(branch==="bank46" || branch==="cancel11" || branch==="commission54"){
      await db.query(`insert into users(uid,role,loc,device,password) values
        ('maker','CASHIER','shop','A','fixture'),('checker','ADMIN','shop','B','fixture')`);
    }
    if(branch==="commission54"){
      await db.query(`
        insert into events(id,name) values('OLD','Legacy school');
        insert into accounting_requests(id,reference,maker,reason,ends,school,starts,bps,payee)
          values(gen_random_uuid(),'OLD-FEE','maker','Original terms','2025-03-31','OLD','2024-04-01',500,'Legacy school');
        insert into accounting_reviews(request_id,reviewer,approved,reason)
          select id,'checker',true,'Confirmed terms' from accounting_requests;
        insert into commission_payments(id,agreement,reference,maker,payee,amount,reason)
          select gen_random_uuid(),id,'VOUCHER-OLD','maker',payee,7301,'Transfer' from accounting_requests;
        insert into commission_authorizations(payment,reviewer,approved,reason)
          select id,'checker',true,'Verified' from commission_payments;
        insert into journal(loc,source,debit,credit,amount)
          select 'OLD','COMMISSION:'||id,'Accrued','Bank',amount from commission_payments;
        insert into commission_results(payment,actor,paid,proof,journal_id,reason)
          select p.id,'maker',true,'Utr-Old',j.id,'Transfer proof' from commission_payments p cross join journal j;`);
    }
    if(branch==="bank46"){
      await db.query(`
        insert into journal(loc,source,debit,credit,amount) values('shop','UTR-OLD','Bank','Receivable',7301);
        insert into bank_batches(id,reference,account,maker) values(gen_random_uuid(),'HISTORY','SHOP','maker');
        insert into bank_rows select gen_random_uuid(),id,current_date,'UPI','IN','UTR-OLD',7301,null from bank_batches;
        insert into bank_reviews(row_id,journal_id,reviewer,reason)
          select b.id,j.id,'checker','Original settlement' from bank_rows b cross join journal j;`);
    }
    if(branch==="cancel11"){
      await db.query(`
        insert into shifts(id,uid,loc,opening) values(gen_random_uuid(),'maker','shop',0);
        insert into invoices(id,intent,loc,uid,shift,total,items)
          select gen_random_uuid(),'PAID-OLD','shop','maker',id,7301,'[]' from shifts;
        insert into pos_pickups(invoice,proof_hash,cost) select id,'old-proof',0 from invoices;
        insert into pos_cancellations(invoice,version,cancelled_by,device,shift,reason,amount)
          select id,1,'maker','A',shift,'Old counter refund',total from invoices;
        insert into journal(loc,source,debit,credit,amount) select loc,'cancel:'||id,'Advances','Cash',total from invoices;`);
    }
    if(branch==="payment109"){
      // Before migration 110 a reviewed bank debit and an unreviewed entry
      // could share an order whose second split matched after the review.
      await db.query(`
        insert into users(uid,role,loc,device,password) values
          ('maker','ADMIN','shop','A','fixture'),('checker','ADMIN','shop','B','fixture');
        insert into publishers(id) values ('P1');
        insert into products(sku,title,price,cost,publisher) values ('BK1','Sample book',8000,7000,'P1');
        insert into procurement(id,reference,sku,publisher,destination,expected_at,creator,approver,
          quantity,received,unit_cost,valuation_cost,invoiced,invoice_cost,matched_at)
          values(gen_random_uuid(),'PO1','BK1','P1','shop',now(),'maker','checker',2,2,7000,7000,2,7000,now());
        insert into split_invoices(id,purchase_id,reference,invoice_date,lines,amount,author,created)
          select gen_random_uuid(),id,ref,dt::date,'[{"skuId":"BK1","quantity":1,"unitPaise":7000}]',7000,'maker',dt
          from procurement cross join (values ('ONE',timestamp '2026-01-01'),('TWO',timestamp '2026-01-03')) i(ref,dt);
        insert into split_matches(invoice_id,matched) select id,created from split_invoices;
        insert into supplier_entries(id,reference,publisher,kind,purchase_id,amount,proposer,reason,loc)
          select gen_random_uuid(),ref,'P1','PAYMENT',id,7000,'maker','Synthetic payment','shop'
          from procurement cross join (values ('BANK1'),('BANK2')) e(ref);
        insert into supplier_decisions(entry,reviewer,approved,reason)
          select id,'checker',true,'Checked original' from supplier_entries where reference='BANK1';
        insert into supplier_statements(id,reference,importer,reason) values(gen_random_uuid(),'S1','maker','Synthetic');
        insert into supplier_debits(id,statement_id,value_date,reference,publisher,invoice,amount)
          select gen_random_uuid(),id,'2026-01-02','BANK1','P1','ONE',7000 from supplier_statements;
        insert into supplier_bank_reviews(debit_id,entry_id,reviewer,reason,reviewed,decision)
          select d.id,e.id,'checker','Compared invoice','2026-01-02','MATCH'
          from supplier_debits d join supplier_entries e using(reference);
      `);
    }
    if(["trade38","opening87","note50","rejection32","credit25","delivery41","holds42","carry57","sealed125"].includes(branch)){
      await db.query(`
        insert into users(uid,role,loc,device,password) values
          ('maker','ADMIN','shop','A','fixture'),('checker','ADMIN','shop','B','fixture');
        insert into publishers(id) values ('OLD-PUB');
        insert into debtors values ('OLD-SCHOOL',1000000,'SCHOOL');`);
    }
    if(["note50","rejection32","credit25","delivery41","holds42","carry57","sealed125"].includes(branch)){
      await db.query("insert into products(sku,title,price,cost,publisher) values('HIST','Historical title',10000,6000,'OLD-PUB')");
    }
    if(branch==="sealed125"){
      await db.query(`
        insert into invoices(id,intent,loc,uid,total,items)
        values(gen_random_uuid(),'SEALED-125','shop','maker',20000,
          '[{"bagId":"ONE","items":[{"skuId":"HIST","quantity":2,"disposition":"HAND_OVER"}]},
            {"bagId":"TWO","items":[{"skuId":"HIST","quantity":1,"disposition":"EXCLUDE"}]}]');
        insert into moves(loc,sku,units,held,source)
          select bin,'HIST',qty,0,id::text from invoices cross join
          (values('shop#ONE',-2),('shop#TWO',-1),('shop',1),('other#ONE',-10)) m(bin,qty);
        insert into journal(loc,source,debit,credit,amount) select loc,id::text,'Cash','Sales',total from invoices;
        insert into cost_history(invoice,source,sku,units,unit_cost,basis)
          select id,id::text,'HIST',2,6000,'COUNTER' from invoices;`);
      assert.equal((await db.query("select moved from delivery_evidence")).rows[0].moved,-1);
    }
    if(branch==="carry57"){
      await db.query(`
        insert into invoices(id,intent,loc,uid,total,items)
          values(gen_random_uuid(),'LEGACY-COST','shop','maker',10000,'[]');
        insert into cost_history(invoice,source,sku,units,unit_cost,basis)
          select id,id::text,'HIST',1,6000,'RESERVATION' from invoices;
        insert into supplier_adjustments(history,at,reason,reference,purchase,change,target,retained,used,landed)
          select id,now(),'LINK:OLD','OLD','PO-ONE',125,125,1,1,6125 from cost_history;`);
      // A replacement missing its compensating adjustment must block the upgrade.
      assert.throws(migrate,/Unreconciled supplier adjustments before migration/);
      assert.equal((await db.query("select to_regclass('supplier_carry') id")).rows[0].id,null);
      assert.equal((await db.query("select count(*)::int n from migrations")).rows[0].n,57);
      await db.query(`insert into supplier_adjustments(history,at,reason,reference,purchase,change,target,retained,used,landed)
          select id,now(),'LINK:NEW','NEW','PO-TWO',-125,0,1,1,6000 from cost_history`);
    }
    if(branch==="credit25"){
      await db.query(`
        insert into users(uid,role,loc,device,password) values('independent','ADMIN','shop','C','fixture');
        insert into procurement(id,reference,sku,publisher,destination,expected_at,creator,approver,quantity,received,unit_cost,
          invoice,fiscal_year,invoice_date,invoiced,invoice_cost,matched_at)
          values(gen_random_uuid(),'OLD-PO','HIST','OLD-PUB','shop',now(),'maker','checker',4,4,6000,
          'OLD-BILL',2024,'2025-02-01',4,6000,now());
        insert into inspection_cases(id,reference,loc,sku,quantity,cost,origin,reported_by,reason)
          values(gen_random_uuid(),'CREDIT-CASE','shop','HIST',2,6000,'LOOSE','maker','Damaged');
        insert into inspection_decisions(case_id,reviewer,outcome,purchase_line,reason)
          select c.id,'checker','RETURN',p.id,'Return' from inspection_cases c cross join procurement p;
        insert into publisher_dispatches(case_id,reference,sender) select case_id,'SENT','maker' from inspection_decisions;
        insert into publisher_credits(case_id,publisher,reference,amount,verified_by,reason)
          select case_id,'OLD-PUB','CREDIT-OLD',12000,'independent','Full claim credit' from publisher_dispatches;`);
    }
    if(branch==="delivery41" || branch==="holds42"){
      await db.query(`
        insert into work_requests(id,kind,loc,maker,reference,reason,detail,expires)
          select gen_random_uuid(),'QUOTE','shop','maker',channel,'Old quote',
          jsonb_build_object('channel',channel,'debtor','OLD-SCHOOL','invoice',20000,'lines',
            '[{"skuId":"HIST","quantity":2,"unitPaise":10000,"costPaise":6000}]'::jsonb),now()+interval '1 day'
          from (values('SCHOOL'),('ROUTED')) as q(channel);
        insert into work_decisions(request_id,version,actor,state,reason)
          select id,1,'checker','APPROVED','Confirmed' from work_requests;
        insert into work_decisions(request_id,version,actor,state,reason,customer_order,debtor)
          select id,2,'maker','ACCEPTED','Accepted',reference,'OLD-SCHOOL' from work_requests;`);
      if(branch==="holds42") await db.query(`
        insert into credit_holds(request_id,actor) select id,'maker' from work_requests;
        insert into work_decisions(request_id,version,actor,state,reason)
          select id,3,'maker','RESERVED','Reserved' from work_requests;`);
    }
    if(branch==="note50" || branch==="delivery41"){
      await db.query(`
        insert into trade(id,debtor,channel,reference,sku,quantity,invoice,cost,due_date,proof,authority,created_by,confirmed_by)
          values(gen_random_uuid(),'OLD-SCHOOL','SCHOOL','BILL','HIST',2,20000,12000,'2025-01-10','POD','NONE','maker','checker');
        insert into trade_lines select id,sku,quantity,10000,6000 from trade;`);
    }
    if(branch==="delivery41"){
      await db.query(`insert into work_decisions(request_id,version,actor,state,reason,invoice_id)
        select w.id,3,'maker','DELIVERED','Pod-Key',t.id from work_requests w cross join trade t where w.reference='SCHOOL'`);
    }
    if(branch==="note50"){
      await db.query(`
        insert into customer_documents(id,kind,debtor,reference,proof,reason,maker,amount,invoice_id)
          select gen_random_uuid(),'NOTE',debtor,'CN-VOID','Memo','Historical allowance','maker',3011,id from trade
          union all select gen_random_uuid(),'NOTE',debtor,'CN-LIVE','Memo','Other allowance','maker',2500,id from trade;
        insert into customer_note_lines select id,'HIST',amount from customer_documents;
        insert into customer_splits select id,invoice_id,amount from customer_documents;
        insert into customer_reviews(document_id,reviewer,approved,reason) select id,'checker',true,'Approved' from customer_documents;
        insert into customer_actions(id,kind,reference,reason,proof,maker,document_id,amount,lines)
          select gen_random_uuid(),'REVERSE','REV-CN','Cancelled','Signed','maker',id,amount,'[]' from customer_documents where reference='CN-VOID';
        insert into action_reviews(action_id,reviewer,approved,reason) select id,'checker',true,'Checked' from customer_actions;
        insert into journal(loc,source,debit,credit,amount)
          select 'trade/'||debtor,id::text,'SalesAllowances','CustomerCredits',amount from customer_documents
          union all select 'trade/'||debtor,id::text,'CustomerCredits','Receivable',amount from customer_documents;
        insert into journal(loc,source,debit,credit,amount)
          select j.loc,a.id::text,j.credit,j.debit,j.amount from customer_actions a join journal j on j.source=a.document_id::text;`);
    }
    if(branch==="rejection32"){
      await db.query(`
        insert into users(uid,role,loc,device,password) values('independent','ADMIN','shop','C','fixture');
        insert into procurement(id,reference,sku,publisher,destination,expected_at,creator,approver,quantity,received,unit_cost,valuation_cost)
          values(gen_random_uuid(),'OLD-ORDER','HIST','OLD-PUB','shop',now(),'maker','checker',3,3,6000,6000);
        insert into inspection_cases(id,reference,loc,sku,quantity,cost,origin,reported_by,reason) values
          (gen_random_uuid(),'PARENT','shop','HIST',3,6000,'LOOSE','maker','Damaged'),
          (gen_random_uuid(),'PARCEL','shop','HIST',3,6000,'PUBLISHER_RETURN','maker','Refused claim');
        insert into inspection_decisions(case_id,reviewer,outcome,purchase_line,reason)
          select c.id,'checker','RETURN',p.id,'Send back' from inspection_cases c cross join procurement p where c.reference='PARENT';
        insert into publisher_dispatches(case_id,reference,sender) select case_id,'SENT','maker' from inspection_decisions;
        insert into supplier_changes(id,case_id,source_version,snapshot,proposer)
          select gen_random_uuid(),case_id,3,'{"kind":"REJECTION","reference":"DENIED","publisher":"OLD-PUB","source":"PARENT","quantity":3,"valuePaise":18000}','maker' from publisher_dispatches;
        insert into supplier_change_reviews(request_id,reviewer,approved,reason) select id,'independent',true,'Signed' from supplier_changes;
        insert into claim_rejections select case_id,id,'OLD-PUB','DENIED',3 from supplier_changes;
        insert into rejection_receipts(case_id,inspection) select case_id,i.id from claim_rejections cross join inspection_cases i where i.reference='PARCEL';`);
    }
    if(branch==="trade38"){
      await db.query(`
        insert into products(sku,title,price,cost,publisher) values('OLD-BK','Old title',11000,6500,'OLD-PUB');
        insert into trade(id,debtor,channel,reference,sku,quantity,invoice,cost,due_date,proof,authority,created_by,confirmed_by)
          values(gen_random_uuid(),'OLD-SCHOOL','ROUTED','OLD-INV','OLD-BK',3,30001,18000,'2026-01-01','POD','AGENT','maker','checker');
        insert into collections(id,trade_id,kind,amount,reference,proof,creator,verifier)
          select gen_random_uuid(),id,'COLLECT',7000,'OLD-COL','Collected','maker','checker' from trade;`);
      assert.throws(migrate,/Non-integral legacy trade rates require review/);
      assert.equal((await db.query("select to_regclass('trade_lines') id")).rows[0].id,null);
      assert.equal((await db.query("select count(*)::int n from migrations")).rows[0].n,38);
      // Correct only the deliberately malformed pre-upgrade fixture.
      await db.query("update trade set invoice=30000 where reference='OLD-INV'");
    }
    if(branch==="opening87"){
      await db.query(`
        insert into control_batches(id,reference,maker,reason,payload,fingerprint)
          values(gen_random_uuid(),'LEGACY','maker','Historical fixture','[]',repeat('a',64));
        insert into control_reviews(batch,reviewer,approved,decision)
          select id,'checker',true,'Original records checked' from control_batches;
        insert into opening_items(reference,batch,kind,code,loc,amount)
          select 'OLD-AP',batch,'AP','OLD-PUB','shop',13000 from control_reviews;
        insert into opening_payments(reference,batch,item,amount)
          select 'OLD-PAY',batch,'OLD-AP',3001 from control_reviews;
        insert into journal(loc,source,debit,credit,amount)
          values('shop','OPENITEM:OLD-AP','Opening','Payable',13000),
                ('shop','OPENPAY:OLD-PAY','Payable','Bank',3001);`);
    }
    const before = await oid();
    assert.ok(before);
    if (branch === "school") {
      // Force a late DDL conflict after the historical receipt renumbering.
      // A failed upgrade must leave both the old ledger and schema usable.
      const receipts = async () =>
        (await db.query("select name,hash from migrations order by name")).rows;
      const original = await receipts();
      await db.query("create table school_quotation_copies(fixture_only boolean)");
      assert.throws(migrate, /school_quotation_copies.*already exists/i);
      assert.deepEqual(await receipts(), original);
      assert.equal(await oid(), before);
    if (branch === "sealed125")
      assert.deepEqual((await db.query("select loc,units,moved,recorded from delivery_evidence")).rows,
        [{loc:"shop",units:2,moved:2,recorded:2}]);
      assert.equal((await db.query("select to_regclass('statement_snapshots') id")).rows[0].id,null);
      await db.query("alter table school_quotation_copies rename to fixture_collision");
      console.log("PASS late migration failure rolled back the receipt moves and earlier DDL");
    }
    migrate();
    migrate();
    assert.equal(await oid(), before);
    if(branch==="carry57"){
      const carry=await db.query(`select c.purchase,c.offset_amount,t.amount from supplier_carry c
        join supplier_change_totals t using(history,purchase) order by c.purchase`);
      assert.deepEqual(carry.rows,[
        {purchase:"PO-ONE",offset_amount:"-125",amount:"0"},
        {purchase:"PO-TWO",offset_amount:"125",amount:"0"},
      ]);
    }
    if(branch==="credit25"){
      const claim=await db.query(`select s.state,s.credited,s.amount,b.balance,p.valuation_cost,n.fiscal_year
        from inspection_status s join procurement p on p.id=s.purchase_line join purchase_balances b on b.id=p.id
        join supplier_invoice_numbers n on n.publisher=p.publisher and n.reference=p.invoice`);
      assert.deepEqual(claim.rows,[{state:"CREDITED",credited:2,amount:"12000",balance:"12000",valuation_cost:"6000",fiscal_year:2024}]);
    }
    if(branch==="delivery41"){
      const delivered=await db.query(`select d.proof_key,d.version,r.remaining,t.reference,h.actor
        from credit_deliveries d join credit_remaining r using(request_id) join trade t on d.invoice_id=t.id
        left join credit_holds h using(request_id)`);
      assert.deepEqual(delivered.rows,[{proof_key:"POD-KEY",version:3,remaining:0,reference:"BILL",actor:null}]);
    }
    if(branch==="holds42"){
      const holds=await db.query(`select w.reference,r.amount,a.quantity,a.version,a.source='credit-hold:'||w.id original
        from work_requests w join credit_reserved r on r.request_id=w.id
        left join credit_allocations a on a.request_id=w.id order by w.reference`);
      assert.deepEqual(holds.rows,[
        {reference:"ROUTED",amount:"20000",quantity:null,version:null,original:null},
        {reference:"SCHOOL",amount:"20000",quantity:2,version:0,original:true},
      ]);
    }
    if(branch==="note50"){
      const net=await db.query(`select count(*)::int entries,sum(case when debit='SalesAllowances' then amount
        when credit='SalesAllowances' then -amount else 0 end) allowances from journal`);
      assert.deepEqual(net.rows,[{entries:6,allowances:"2500"}]);
      const notes=await db.query(`select b.reference,b.state,b.remaining,s.amount applied,u.amount reversed
        from customer_balances b left join posted_splits s on s.document_id=b.id
        left join customer_reversals v on v.document_id=b.id left join reversal_splits u on u.action_id=v.id order by b.reference`);
      assert.deepEqual(notes.rows,[
        {reference:"CN-LIVE",state:"POSTED",remaining:"0",applied:"2500",reversed:null},
        {reference:"CN-VOID",state:"REVERSED",remaining:"0",applied:null,reversed:"3011"},
      ]);
      assert.equal((await db.query("select outstanding from exposure")).rows[0].outstanding,"17500");
      assert.equal((await db.query('select "netPaise" from return_capacity')).rows[0].netPaise,"17500");
    }
    if(branch==="rejection32"){
      const claim=await db.query("select state,returned,disposed,outstanding,parcels from inspection_status where reference='PARENT'");
      assert.deepEqual(claim.rows,[{state:"RETURN_RECEIVED",returned:3,disposed:0,outstanding:0,parcels:[{reference:"PARCEL",quantity:3}]}]);
    }
    if(branch==="commission54"){
      const payments=await db.query(`select p.net,p.revision,p.active_proof,f.proof,p.active_entry=p.journal_id original
        from commission_positions p join commission_proofs f on p.id=f.payment`);
      assert.deepEqual(payments.rows,[{net:"7301",revision:3,active_proof:"Utr-Old",proof:"UTR-OLD",original:true}]);
    }
    if(branch==="bank46"){
      const history=await db.query(`select c.amount,m.account,m.rail,m.legacy_row=c.row_id legacy,
        s.state,s."feePaise",j.available from live_bank_claims c join current_routes m using(journal_id)
        join bank_register s on s.id=c.row_id join bank_remaining j on j.id=c.journal_id`);
      assert.deepEqual(history.rows,[{amount:"7301",account:"SHOP",rail:"UPI",legacy:true,
        state:"MATCHED",feePaise:0,available:"0"}]);
    }
    if(branch==="cancel11"){
      const history=await db.query(`select c.amount,c.request,b.outstanding,b.cancelled,j.amount refund
        from pos_cancellations c join previous_pickup_cancellations using(invoice)
        join pickup_balances b using(invoice) join journal j on j.source='cancel:'||c.invoice`);
      assert.deepEqual(history.rows,[{amount:"7301",request:null,outstanding:"0",cancelled:true,refund:"7301"}]);
      assert.equal((await db.query("select from pickup_refund_decisions")).rowCount,0);
    }
    if(branch==="payment109"){
      const docs=await db.query(`select e.reference,d.invoice,d.source from supplier_payment_documents d
        join supplier_entries e on e.id=d.entry_id order by e.reference`);
      assert.deepEqual(docs.rows,[
        {reference:"BANK1",invoice:"ONE",source:"REVIEW"},
        {reference:"BANK2",invoice:"ONE, TWO",source:"MIGRATION"},
      ]);
    }
    const rows = (
      await db.query("select name,hash from migrations order by name")
    ).rows;
    if(branch==="trade38"){
      const converted=await db.query(`select l.quantity,l.unit_paise,l.cost_paise,l.supplier_code,l.pre_review,
        e.outstanding,e.custody,p.remaining,p.needs_review
        from trade_lines l join exposure e on e.id=l.trade_id join route_payables p on p.trade_id=e.id`);
      assert.deepEqual(converted.rows,[{quantity:3,unit_paise:"10000",cost_paise:"6000",supplier_code:"OLD-PUB",
        pre_review:true,outstanding:"23000",custody:"7000",remaining:"18000",needs_review:true}]);
    }
    if(branch==="opening87"){
      const due=await db.query(`select d.initial,d.amount,d.balance,d.revision,s.reference,s.cancellation,s.matched
        from opening_due d join opening_settlements s on s.item=d.reference`);
      assert.deepEqual(due.rows,[{initial:"13000",amount:"13000",balance:"9999",revision:0,
        reference:"OLD-PAY",cancellation:null,matched:false}]);
      assert.equal((await db.query("select count(*)::int n from journal")).rows[0].n,2);
    }
    assert.equal(rows.length, migrationCount);
    for (let i = 1; i <= migrationCount; i++)
      assert.deepEqual(rows[i - 1], { name: name(i), hash: digest(i) });
    console.log(
      "PASS",
      branch,
      "upgrade and repeat migration preserve original table and all", migrationCount, "hashes",
    );
  }
} finally {
  await db.end();
}
