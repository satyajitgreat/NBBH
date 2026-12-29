import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import pg from "pg";
import { recoveryDigest, recoveryOrdering } from "../scripts/recovery-controls.mjs";
import { target } from "../database/target.mjs";
assert.equal(process.env.APP_ENV, "test");
assert.equal(process.env.NBBH_DRILL, "disposable");
const db = new pg.Client(target().config);
function check(strict, status) {
  const r = spawnSync(
    process.execPath,
    ["scripts/reconcile.mjs", ...(strict ? ["--cutover"] : [])],
    { encoding: "utf8" },
  );
  assert.equal(r.status, status, r.stderr || r.stdout);
  return JSON.parse(r.stdout);
}
async function verifyRecoveryCoverage() {
  // Check the owner-visible schema in this empty, disposable database.
  // Credential and session tables stay outside the restricted report role.
  const privateTables = ["sessions", "staff_identity", "staff_invites", "staff_sessions"];
  const {rows} = await db.query(`
    select t.relname as name,
           array(select a.attname::text from pg_attribute a
                 where a.attrelid = t.oid and a.attnum = any(k.conkey)) as pk
    from pg_class t left join pg_constraint k on k.conrelid=t.oid and k.contype='p'
    where t.relnamespace='public'::regnamespace and t.relkind in ('r','p')
  `);
  assert.deepEqual(rows.map(r=>r.name).sort(),
    [...Object.keys(recoveryOrdering), ...privateTables].sort(),
    "Every migrated table needs an explicit recovery decision");
  const missing = [];
  for (const {name,pk} of rows) {
    if (privateTables.includes(name)) continue;
    const keys = recoveryOrdering[name].split(",").map(item =>
      item.trim().replace(/ collate "C"$/i, "").replaceAll('"', ""));
    if (!pk.length || pk.some(key=>!keys.includes(key))) missing.push({name,pk,keys});
  }
  assert.deepEqual(missing, [], "Recovery needs deterministic row ordering");
}
await db.connect();
try {
  await verifyRecoveryCoverage();
  await db.query("begin");
  const initial = await recoveryDigest(db,{overdue_cartons:"0",unchecked_cartons:"1"});
  assert.equal(await recoveryDigest(db,{overdue_cartons:"1",unchecked_cartons:"1"}),initial);
  assert.notEqual(await recoveryDigest(db,{overdue_cartons:"0",unchecked_cartons:"0"}),initial);
  const evidence={overdue_cartons:"0",unchecked_cartons:"1"};
  const closing=await recoveryDigest(db,evidence,{cutover:true});
  await db.query("insert into migrations(name,hash) values('999.sql',repeat('a',64))");
  assert.notEqual(await recoveryDigest(db,evidence),initial);
  assert.equal(await recoveryDigest(db,evidence,{cutover:true}),closing);
  await db.query("update stock set held=1 where loc='shop' and sku='BK1'");
  assert.notEqual(await recoveryDigest(db,{overdue_cartons:"0",unchecked_cartons:"1"}),initial);
  assert.notEqual(await recoveryDigest(db,evidence,{cutover:true}),closing);
  await db.query("rollback");
  const clean = check(true, 0);
  const limit = await db.query("select credit_limit from debtors where id='School-A'");
  await db.query("update debtors set credit_limit=credit_limit+1 where id='School-A'");
  assert.notEqual(check(true, 0).controlDigest, clean.controlDigest);
  await db.query("update debtors set credit_limit=$1 where id='School-A'",[limit.rows[0].credit_limit]);
  assert.equal(clean.noShipments, true);
  assert.equal(clean.cleared, true);
  assert.equal(check(true, 0).controlDigest, clean.controlDigest);
  await db.query(`insert into service_gate_log(revision,actor,action,mode,prior_mode,reason,evidence,devices,reconciled,devices_checked)
    values(2,'admin','STOP','HOLD','OPEN','Synthetic pause','AUDIT-STOP','[]',false,false);
    update service_gate set revision=2,mode='HOLD'`);
  assert.notEqual(check(true,0).controlDigest,clean.controlDigest);
  await db.query(
    "insert into shifts(id,uid,loc,opening) values(gen_random_uuid(),'cashier','shop',0)",
  );
  assert.equal(check(false, 0).ok, true);
  const open = check(true, 1);
  assert.equal(open.cleared, false);
  assert.deepEqual(open.blocked, ["open_shifts"]);
  await db.query(
    "update shifts set counted=0,closed=now() where uid=\'cashier\'",
  );
  assert.deepEqual(check(true, 1).blocked, ["unsigned_shifts"]);
  assert.notEqual(open.controlDigest, clean.controlDigest);
  await db.query(`insert into supplier_entries(id,reference,publisher,kind,amount,proposer,reason,loc)
    values(gen_random_uuid(),'PENDING-CLOSE','P1','ADVANCE',500,'admin','Pending bank advice','shop')`);
  assert.equal(check(false,0).open_supplier_entries,"1");
  assert.ok(check(true,1).blocked.includes("open_supplier_entries"));
  await db.query(`insert into supplier_decisions(entry,reviewer,approved,reason)
    select id,'controller',false,'Unconfirmed debit' from supplier_entries where reference='PENDING-CLOSE'`);
  assert.deepEqual(check(true,1).blocked,["unsigned_shifts"]);
  await db.query(`insert into control_batches(id,reference,maker,reason,payload,fingerprint)
    values(gen_random_uuid(),'OPEN-HOLD','admin','Synthetic opening',
    '[{"kind":"AP","code":"P1","reference":"HOLD-AP","location":"shop","amountPaise":100}]',repeat('a',64))`);
  assert.equal(check(false,0).open_balance_batches,"1");
  assert.ok(check(true,1).blocked.includes("open_balance_batches"));
  await db.query(`insert into control_reviews(batch,reviewer,approved,decision)
    select id,'controller',false,'Evidence missing' from control_batches where reference='OPEN-HOLD'`);
  assert.deepEqual(check(true,1).blocked,["unsigned_shifts"]);
  await db.query(`insert into bank_batches(id,reference,account,maker) values(gen_random_uuid(),'WEEK-1','SHOP','admin');
    insert into bank_rows select gen_random_uuid(),id,current_date,'UPI','IN','FIRST-ROW',100,null
      from bank_batches where reference='WEEK-1';
    insert into bank_maps(id,account,rail,maker,reason)
      values(gen_random_uuid(),'SHOP','UPI','admin','Verify first account');
    insert into accounting_requests(id,reference,maker,reason,ends,entries,total,watermark)
      values(gen_random_uuid(),'PENDING-PERIOD','admin','Signed trial balance','2001-01-01',0,0,0)`);
  const pendingBank=check(false,0);
  assert.equal(pendingBank.open_bank_rows,"1");
  assert.equal(pendingBank.open_bank_maps,"1");
  assert.equal(pendingBank.open_accounting_requests,"1");
  const hold=check(true,1);
  for (const k of ["open_bank_rows","open_bank_maps","open_accounting_requests"]) assert.ok(hold.blocked.includes(k));
  await db.query(`insert into bank_reviews(row_id,reviewer,reason)
      select id,'controller','Incorrect import' from bank_rows where reference='FIRST-ROW';
    insert into bank_map_reviews(mapping,reviewer,approved,reason)
      select id,'controller',false,'Wrong account' from bank_maps where reason='Verify first account';
    insert into accounting_reviews(request_id,reviewer,approved,reason)
      select id,'controller',false,'Period still open' from accounting_requests where reference='PENDING-PERIOD'`);
  assert.deepEqual(check(true,1).blocked,["unsigned_shifts"]);
  await db.query(`insert into customer_documents(id,kind,debtor,reference,proof,reason,maker,amount)
    values(gen_random_uuid(),'RECEIPT','School-A','HOLD-RECEIPT','UTR-HOLD','Unverified funds','admin',100)`);
  assert.equal(check(false,0).open_customer_documents,"1");
  assert.ok(check(true,1).blocked.includes("open_customer_documents"));
  await db.query(`insert into customer_reviews(document_id,reviewer,approved,reason)
    select id,'controller',false,'Incorrect amount' from customer_documents where reference='HOLD-RECEIPT'`);
  assert.deepEqual(check(true,1).blocked,["unsigned_shifts"]);
  const malformed = {school:"Synthetic",year:null,lines:[{label:"Class 1",sets:1,pricePaise:100}],
    sets:1,listPaise:100,discountPaise:0,salesPaise:100,eligiblePaise:100,
    basis:"all",commissionBps:1000,commissionPaise:11,capPaise:null};
  await db.query("insert into school_quotation_copies(author,school_id,offer) values('admin','A',$1)",[malformed]);
  const broken = check(false,1);
  assert.equal(broken.school_quotation_drift,"1");
  assert.equal(broken.ok,false);
  assert.ok(check(true,1).blocked.includes("consistency"));
  assert.equal(broken.rejected_receipt_drift,"0");
  await db.query(`insert into inspection_cases(id,reference,loc,sku,quantity,cost,origin,reported_by,reason)
    values(gen_random_uuid(),'ORPHAN-RETURN','shop','BK1',1,7000,'PUBLISHER_RETURN','warehouse','Synthetic orphan')`);
  const orphan = check(false,1);
  assert.equal(orphan.rejected_receipt_drift,"1");
  assert.ok(check(true,1).blocked.includes("consistency"));
  assert.equal(orphan.publisher_dispatch_drift,"0");
  await db.query(`with cases as (
    insert into inspection_cases(id,reference,loc,sku,quantity,cost,origin,reported_by,reason)
    select gen_random_uuid(),ref,'shop','BK1',1,7000,'LOOSE','warehouse','Synthetic dispatch'
    from (values ('SHIP-DUP'),('ship-dup')) as x(ref) returning id,reference
  ), decisions as (
    insert into inspection_decisions(case_id,reviewer,outcome,reason)
    select id,'admin','RESTOCK','No dispatch permitted' from cases returning case_id
  )
  insert into publisher_dispatches(case_id,reference,sender)
  select id,reference,'warehouse' from cases join decisions on case_id=id`);
  const duplicate = check(false,1);
  assert.equal(duplicate.publisher_dispatch_drift,"1");
  assert.equal(Number(duplicate.inspection_drift),Number(orphan.inspection_drift)+2);
  await db.query(`insert into procurement(id,reference,sku,publisher,destination,expected_at,creator,
    quantity,unit_cost,valuation_cost) values(gen_random_uuid(),'CLOSE-PO','BK1','P1','shop',now(),'admin',1,7000,7000);
    insert into invoice_corrections(id,purchase_id,proposer,document,reason,original,corrected)
      select gen_random_uuid(),id,'admin','CORR-1','Synthetic correction','[]','[]' from procurement where reference='CLOSE-PO';
    insert into supplier_changes(id,purchase_id,source_version,snapshot,proposer)
      select gen_random_uuid(),id,1,'{"kind":"RATE"}','admin' from procurement where reference='CLOSE-PO'`);
  const pending=check(true,1);
  assert.ok(pending.blocked.includes("open_invoice_corrections"));
  assert.ok(pending.blocked.includes("open_supplier_changes"));
  assert.equal(check(false,1).invoice_review_drift,"0");
  await db.query(`insert into invoice_reviews(correction,reviewer,approved,reason)
    select id,proposer,true,'Synthetic self approval' from invoice_corrections where document='CORR-1'`);
  assert.equal(check(false,1).invoice_review_drift,"1");
  await db.query(`insert into opening_items(reference,batch,kind,code,loc,amount)
    select 'HOLD-AP',id,'AP','P1','shop',100 from control_batches where reference='OPEN-HOLD'`);
  const invalidOpening=check(false,1);
  assert.equal(invalidOpening.opening_approval_drift,"1");
  assert.equal(invalidOpening.opening_item_drift,"1");
  await db.query(`insert into journal(loc,source,debit,credit,amount)
    values('shop','OPENITEM:UNLINKED','Inventory','Opening',1),
          ('shop','OPENPAY:UNLINKED','Bank','Receivable',1)`);
  const detached=check(false,1);
  assert.equal(detached.opening_item_drift,"2");
  assert.equal(detached.opening_payment_drift,"1");
  await db.query(`insert into bank_maps(id,account,rail,maker,reason)
      values(gen_random_uuid(),'OTHER','BANK','admin','Synthetic unlinked approval');
    insert into bank_map_reviews(mapping,reviewer,approved,reason)
      select id,maker,true,'Self approval' from bank_maps where reason='Synthetic unlinked approval';
    insert into bank_changes(id,reference,maker,reason,row_id,old_account,old_rail,revision)
      select gen_random_uuid(),'BAD-UNDO','admin','Invalid undo',id,'SHOP','UPI',2 from bank_rows where reference='FIRST-ROW'`);
  assert.ok(check(true,1).blocked.includes("open_bank_changes"));
  await db.query(`insert into bank_change_reviews(request,reviewer,approved,reason)
      select id,'controller',true,'Declined original' from bank_changes where reference='BAD-UNDO'`);
  await db.query(`insert into bank_routes(journal_id,account,rail,mapping)
      select j.id,'SHOP','UPI',m.id from journal j cross join bank_maps m
      where j.source='OPENPAY:UNLINKED' and m.reason='Verify first account';
    insert into bank_changes(id,reference,maker,reason,journal_id,old_account,old_rail,revision,account,rail)
      select gen_random_uuid(),'BAD-ROUTE','admin','Skipped revision',id,'SHOP','UPI',3,'SHOP','BANK'
      from journal where source='OPENPAY:UNLINKED';
    insert into bank_change_reviews(request,reviewer,approved,reason)
      select id,'controller',true,'Incorrect history' from bank_changes where reference='BAD-ROUTE'`);
  const badBank=check(false,1);
  assert.equal(badBank.bank_mapping_drift,"2");
  assert.equal(badBank.bank_revision_drift,"1");
  assert.equal(badBank.bank_undo_drift,"1");
  assert.ok(check(true,1).blocked.includes("open_bank_journals"));
  await db.query(`insert into journal(loc,source,debit,credit,amount) values('shop','cancel:orphan','Advances','Cash',100);
    insert into commission_payments(id,agreement,reference,maker,payee,amount,reason)
      select gen_random_uuid(),id,'VOID-PAY','admin','School',100,'Invalid historical agreement'
      from accounting_requests where reference='PENDING-PERIOD';
    insert into commission_changes(id,reference,payment,revision,original,kind,amount,proof,reason,maker)
      select gen_random_uuid(),'VOID-CHANGE',p.id,5,j.id,'CORRECTION',0,null,'Wrong journal','admin'
      from commission_payments p cross join journal j where p.reference='VOID-PAY' and j.source='cancel:orphan'`);
  const held=check(true,1);
  assert.ok(held.blocked.includes("open_commission_payments"));
  assert.ok(held.blocked.includes("open_commission_changes"));
  await db.query(`insert into commission_decisions(request,reviewer,approved,reason,entry)
      select c.id,'controller',true,'Out of sequence',c.original from commission_changes c where reference='VOID-CHANGE'`);
  const corrupted=check(false,1);
  assert.equal(corrupted.cancellation_drift,"1");
  assert.equal(corrupted.commission_history_drift,"1");
  await db.query(`insert into trade(id,debtor,channel,reference,sku,quantity,invoice,cost,due_date,proof,authority,created_by,confirmed_by)
      values(gen_random_uuid(),'School-A','ROUTED','DISPUTE-TEST','BK1',1,10000,7000,current_date,'Signed','NONE','admin','controller');
    insert into route_disputes(id,invoice,reference,maker,reason,proof)
      select gen_random_uuid(),id,'CLOSE-CASE','admin','Supplier rejected invoice','Memo' from trade where reference='DISPUTE-TEST';
    insert into customer_actions(id,kind,reference,reason,proof,maker,document_id,amount,lines)
      select gen_random_uuid(),'REFUND','VOID-REFUND','Rejected payment','Proof','admin',id,100,'[]'
      from customer_documents where reference='HOLD-RECEIPT';
    insert into supplier_changes(id,case_id,source_version,snapshot,proposer)
      select gen_random_uuid(),id,3,'{"kind":"REJECTION","quantity":1}','admin' from inspection_cases where reference='SHIP-DUP';
    insert into claim_rejections select case_id,id,'P1','CASE-REFUSED',1 from supplier_changes where snapshot->>'kind'='REJECTION'`);
  const disputes=check(true,1);
  for(const key of ["open_route_disputes","open_customer_actions","open_rejected_claims"])
    assert.ok(disputes.blocked.includes(key),key);
  assert.equal(check(false,1).route_dispute_drift,"0");
  await db.query(`insert into route_resolutions(dispute,reviewer,reason,proof)
      select id,maker,'Self resolution','Invalid evidence' from route_disputes where reference='CLOSE-CASE';
    insert into reversal_splits(action_id,trade_id,amount)
      select a.id,t.id,100 from customer_actions a cross join trade t where a.reference='VOID-REFUND' and t.reference='DISPUTE-TEST'`);
  const invalidHistory=check(false,1);
  assert.equal(invalidHistory.route_dispute_drift,"1");
  assert.equal(invalidHistory.customer_evidence_drift,"1");
  assert.equal(invalidHistory.customer_reversal_drift,"1");
  // A closed, fully returned lease must still expose historical self-review.
  await db.query(`insert into staff_invites(id,uid,email,role,loc,issuer,status)
    values(gen_random_uuid(),'cashier','cutoff@example.invalid','CASHIER','shop','admin','USED');
    insert into staff_identity(uid,email,invitation,salt,factor,last_counter)
      select uid,email,id,'fixture','fixture',0 from staff_invites where email='cutoff@example.invalid';
    insert into offline_grants(id,uid,device,shift,loc,sku,title,price,quantity,remaining,expires,state,closed_at)
      select gen_random_uuid(),uid,'cutoff',id,loc,'BK1','Fixture',100,1,0,now()+interval '2 hours','CLOSED',clock_timestamp()
      from shifts where uid='cashier' limit 1;
    insert into moves(loc,sku,units,held,source)
      select loc,sku,0,1,'lease:'||id from offline_grants where device='cutoff'
      union all select loc,sku,0,-1,'return:'||id from offline_grants where device='cutoff';
    insert into counter_claims(id,grant_id,reference,amount,observed)
      select gen_random_uuid(),id,'000123456789',100,issued from offline_grants where device='cutoff'`);
  const before = check(false,1);
  assert.equal(before.offline_drift,"0");
  assert.equal(before.claim_drift,"0");
  await db.query(`insert into recovery_requests(id,grant_id,proposer,evidence)
      select gen_random_uuid(),id,'admin','{}' from offline_grants where device='cutoff';
    insert into recovery_decisions(request,reviewer,approved,reason)
      select id,proposer,false,'Self review' from recovery_requests where proposer='admin';
    insert into claim_findings(id,claim,revision,maker,action,proof,reason)
      select gen_random_uuid(),id,1,'admin','RETURNED','CHECK-BANK','Test finding' from counter_claims where reference='000123456789';
    insert into claim_checks(finding,reviewer,approved,decision)
      select id,maker,false,'Self rejection' from claim_findings where proof='CHECK-BANK';
    insert into claim_findings(id,claim,revision,maker,action,proof,reason)
      select gen_random_uuid(),claim,3,'admin','NO_DEBIT','REVISED','Later evidence' from claim_findings where proof='CHECK-BANK'`);
  const after = check(false,1);
  assert.equal(after.offline_drift,"1");
  assert.equal(after.claim_drift,"1");
  // Keep ordinary work in progress visible. Pending requests must never
  // substitute for posted collections or authorize a reversal journal.
  await db.query(`insert into collections(id,trade_id,kind,amount,reference,proof,creator)
      select gen_random_uuid(),id,'BANK',100,'OPEN-COLLECT','Deposit','admin' from trade where reference='DISPUTE-TEST';
    insert into collections(id,trade_id,kind,amount,reference,proof,creator,verifier)
      select gen_random_uuid(),id,'BANK',100,'BAD-COLLECT','Deposit','admin','controller' from trade where reference='DISPUTE-TEST';
    insert into collection_reversals(id,collection,reference,proof,amount,maker,reason)
      select gen_random_uuid(),id,'BAD-REVERSAL','Memo',50,'admin','Partial refund' from collections where reference='BAD-COLLECT';
    insert into journal(loc,source,debit,credit,amount)
      select 'trade/School-A',id::text,'Receivable','Bank',50 from collection_reversals where reference='BAD-REVERSAL';
    insert into journal(loc,source,debit,credit,amount)
      values('shop','CORRECT:detached','Expense','Accrued',25);
    insert into supplier_changes(id,purchase_id,source_version,snapshot,proposer)
      select gen_random_uuid(),id,1,'{"kind":"AMENDMENT","reference":"MISSING-REVISION"}','admin'
      from procurement where reference='CLOSE-PO';
    insert into supplier_change_reviews(request_id,reviewer,approved,reason)
      select id,'controller',true,'No purchase amendment recorded' from supplier_changes
      where snapshot->>'reference'='MISSING-REVISION'`);
  const openCollections=check(true,1);
  assert.ok(openCollections.blocked.includes("open_collections"));
  assert.ok(openCollections.blocked.includes("open_collection_reversals"));
  const unsupported=check(false,1);
  assert.equal(unsupported.collection_posting_drift,"1");
  assert.equal(unsupported.collection_reversal_drift,"1");
  assert.equal(unsupported.correction_drift,"1");
  assert.equal(unsupported.amendment_drift,"1");
  await db.query(`insert into journal(loc,source,debit,credit,amount)
    select 'trade/School-A',id::text,'Bank','Receivable',100 from collections where reference='BAD-COLLECT';
    insert into collection_reviews(request,approved,reviewer,reason)
    select id,false,'controller','Declined' from collection_reversals where reference='BAD-REVERSAL';
    insert into collection_declines(collection,reviewer,reason)
    select id,'controller','Declined' from collections where reference='OPEN-COLLECT'`);
  const settled=check(false,1);
  assert.equal(settled.open_collections,"0");
  assert.equal(settled.open_collection_reversals,"0");
  assert.equal(settled.collection_posting_drift,"0");
  assert.equal(settled.collection_reversal_drift,"1");
  console.log("PASS collection decisions, detached corrections and missing purchase revision");
  await db.query(`insert into journal(loc,source,debit,credit,amount)
      values('shop','BANKFEE:detached','BankFees','Bank',1),('shop','BANKREFUND:detached','Bank','BankFees',1);
    insert into procurement(id,reference,sku,publisher,destination,expected_at,creator,approver,
      quantity,unit_cost,valuation_cost,version,invoiced,invoice_cost)
      values(gen_random_uuid(),'BROKEN-HISTORY','BK1','P1','shop',now(),'admin','controller',3,7000,7000,3,2,7000);
    insert into supplier_changes(id,purchase_id,source_version,snapshot,proposer)
      select gen_random_uuid(),id,2,'{"kind":"RATE","publisher":"P1","source":"BROKEN-HISTORY","valuePaise":21003,
        "lines":[{"skuId":"BK1","quantity":3,"received":0,"previousPaise":7000,"unitPaise":7001}]}','admin'
      from procurement where reference='BROKEN-HISTORY';
    insert into supplier_change_reviews(request_id,reviewer,approved,reason)
      select id,'controller',true,'Approved but not applied' from supplier_changes where snapshot->>'source'='BROKEN-HISTORY';
    insert into split_invoices(id,purchase_id,reference,invoice_date,lines,amount,author)
      select gen_random_uuid(),id,'BAD-SPLIT',current_date,'[{"skuId":"BK1","quantity":1,"through":2,"unitPaise":7000}]',7000,'admin'
      from procurement where reference='BROKEN-HISTORY';
    insert into return_terms(action_id) select id from customer_actions where reference='VOID-REFUND'`);
  const history=check(false,1);
  assert.equal(history.fee_drift,"1");
  assert.equal(history.bank_reversal_drift,"1");
  assert.equal(history.rate_drift,"1");
  assert.equal(history.split_drift,"1");
  assert.equal(history.exchange_drift,"1");
  console.log("PASS detached bank fees, unposted approved rate, skipped split quantity and unrelated return terms");
  await db.query(`insert into journal(loc,source,debit,credit,amount)
    values('shop','ADVVOID:orphan','Opening','CustomerDeposit',25),('shop','OPENFUND:orphan','Bank','Opening',25);
    insert into payment_cases(id,payment_id,fingerprint,maker,action,reference,reason,net,fee,snapshot)
    values(gen_random_uuid(),'BAD-CASE','wrong','admin','NO_DEBIT','NO-DEBIT-001','Mismatched snapshot',0,0,
      '{"payment_id":"OTHER","fingerprint":"wrong","status":"FAILED"}');
    insert into payment_decisions(case_id,reviewer,approved,reason,bank_proof)
    select id,'controller',true,'Reviewed','NO-DEBIT-001' from payment_cases where payment_id='BAD-CASE';
    insert into orders(id,event,state,version,detail,cashier)
      values(gen_random_uuid(),'A','FUNDED',1,'{"items":[],"fixture":true}','cashier');
    insert into receipts(id,intent,loc,uid,shift,amount,tender)
      select gen_random_uuid(),o.id::text,o.event,o.cashier,s.id,100,100 from orders o cross join shifts s
      where o.detail ? 'fixture' and s.uid='cashier' limit 1;
    insert into guest_cases(id,order_id,receipt,owner,reason,amount,prior_state)
      select gen_random_uuid(),o.id,t.id,'admin','Awaiting decision',100,'FUNDED'
      from orders o join receipts t on t.intent=o.id::text where o.detail ? 'fixture';
    insert into journal(loc,source,debit,credit,amount)
      select 'A',id::text,'Advances','Cash',100 from guest_cases where reason='Awaiting decision'`);
  const unmatched=check(false,1);
  assert.equal(unmatched.payment_review_drift,"1");
  assert.equal(unmatched.opening_journal_drift,"2");
  assert.equal(unmatched.guest_refund_drift,"1");
  console.log("PASS unsupported payment decision, detached opening journals and unapproved guest posting");
  await db.query(`insert into journal(loc,source,debit,credit,amount) values
    ('shop','CREDIT:detached','Payable','ReturnVariance',25),
    ('shop','CREDIT:detached','ReturnVariance','Payable',25),
    ('shop',null,'ReturnVariance','Damage',15)`);
  const detachedCredit = check(false,1);
  assert.equal(detachedCredit.purchase_ledger, unmatched.purchase_ledger);
  assert.equal(Number(detachedCredit.inspection_drift),Number(unmatched.inspection_drift)+2);
  console.log("PASS offsetting supplier variance entries without a credit note");
  assert.equal(unmatched.return_drift,"0");
  await db.query(`insert into recipes(id,event,detail)
    select 'SAME-GRADE',event,detail||'{"recipeId":"SAME-GRADE"}' from recipes where id='A-5-Hindi';
    insert into bags(id,loc,recipe,items)
    select 'OBS-'||n,'A','A-5-Hindi','[{"skuId":"BK1","quantity":2},{"skuId":"BK2","quantity":1}]'::jsonb
    from generate_series(1,7) n;
    insert into sealed_transfers(id,bag,reference,origin,destination,sender,expected_at)
    select gen_random_uuid(),id,id,'A','shop','bags',now()+interval '1 day' from bags where id like 'OBS-%';
    insert into delivery_rejections(transfer_id,kind,expected_recipe,observed,reason,actor)
    select id,case bag when 'OBS-6' then 'WRONG_CLASS' when 'OBS-7' then 'DAMAGED_SEAL' else 'MISSING_BOOKS' end,
      case bag when 'OBS-6' then 'SAME-GRADE' else 'A-5-Hindi' end,
      case bag
        when 'OBS-1' then '[{"skuId":"BK2","quantity":1},{"skuId":"BK1","quantity":0}]'::jsonb
        when 'OBS-2' then '[{"skuId":"BK1","quantity":2},{"skuId":"BK2","quantity":1}]'
        when 'OBS-3' then '[{"skuId":"BK1","quantity":1},{"skuId":"BK1","quantity":1}]'
        when 'OBS-4' then '[{"skuId":"BK1","quantity":3},{"skuId":"BK2","quantity":0}]'
        when 'OBS-5' then '[{"skuId":"BK1","quantity":"1"},{"skuId":"BK2","quantity":0}]'
        when 'OBS-6' then '[]'
        else '[{"skuId":"BK2","quantity":0}]' end,
      'Synthetic receiver observation','warehouse' from sealed_transfers where bag like 'OBS-%'`);
  assert.equal(check(false,1).return_drift,"6");
  console.log("PASS independent shortage evidence, same-grade substitution and unrelated counts");
  // Balance each parcel bin so only receipt identity and chronology differ.
  await db.query(`insert into inspection_cases(id,reference,loc,sku,quantity,cost,origin,reported_by,reason)
    select gen_random_uuid(),'TIMING-'||n,'shop','BK1',2,7000,'LOOSE','warehouse','Synthetic return'
    from generate_series(1,5) n;
    insert into inspection_decisions(case_id,reviewer,outcome,purchase_line,reason)
      select i.id,'admin','RETURN',p.id,'Synthetic decision' from inspection_cases i cross join procurement p
      where i.reference like 'TIMING-%' and p.reference='CLOSE-PO';
    insert into publisher_dispatches(case_id,reference,sender,sent)
      select id,reference,'warehouse',now()-interval '2 days' from inspection_cases where reference like 'TIMING-%';
    insert into publisher_replacements(id,case_id,publisher,reference,quantity,barcode,receiver,reason,received)
      select gen_random_uuid(),id,'P1',case reference when 'TIMING-4' then 'DUPLICATE' when 'TIMING-5' then 'duplicate'
        else reference||'-'||n end,1,'BK1','warehouse','Synthetic receipt',
        case when reference='TIMING-3' then now()-interval '3 days' else now()-interval '1 day'+n*interval '1 second' end
      from inspection_cases cross join generate_series(1,2) n
      where reference like 'TIMING-%' and (n=1 or reference='TIMING-1');
    insert into replacement_reviews(receipt,reviewer,approved,reason,reviewed)
      select id,'controller',false,'Synthetic review',received-interval '1 minute'
      from publisher_replacements where reference='TIMING-2-1';
    insert into stock(loc,sku,units) select 'replacement:'||id,'BK1',quantity from publisher_replacements;
    insert into moves(loc,sku,units,held,source)
      select m.loc,'BK1',m.units,0,'EXCHANGE:'||p.id from publisher_replacements p
      cross join lateral (values ('replacement:'||p.id,p.quantity),('publisher:'||p.case_id,-p.quantity)) m(loc,units)`);
  assert.equal(check(false,1).publisher_replacement_drift,"5");
  console.log("PASS overlapping parcels, receipt before dispatch, early review and repeated publisher references");
  const first = {journal:"1",day:"2000-01-01",change:20,amount:20,balance:30};
  const last = {journal:"2",day:"2000-01-02",change:-20,amount:20,balance:10};
  const snapshot = {kind:"CUSTOMER",code:"TEST",start:first.day,end:last.day,
    opening:10,closing:10,increases:20,decreases:20,entries:[first,last]};
  for (const change of [{},{entries:[{...first,balance:31},last]},
    {entries:[first,{...last,journal:first.journal}]},{increases:21,decreases:21},
    {entries:[first,{...last,day:"2000-01-03"}]},{entries:[{...first,amount:21},last]}])
    await db.query("insert into statement_snapshots(id,maker,report) values(gen_random_uuid(),'admin',$1)",
      [{...snapshot,...change}]);
  assert.equal(check(false,1).statement_drift,"5");
  console.log("PASS statement running balances, journal uniqueness, gross totals, amounts and cutoff");
  console.log("PASS strict cutoff and unsigned shift in isolated PostgreSQL");
} finally {
  await db.end();
}
