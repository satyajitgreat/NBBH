#!/usr/bin/env bash
# Run in the disposable Linux test image with a clean workspace.
set -euo pipefail
umask 077
[[ "$APP_ENV" == test ]]
suite=${1:-fulfilment}
[[ "$suite" == controls || "$suite" == guest-service || "$suite" == routing || "$suite" == fulfilment || "$suite" == receivables || "$suite" == customer-actions || "$suite" == profit || "$suite" == attribution || "$suite" == shift-control || "$suite" == custody || "$suite" == bank-changes || "$suite" == costing || "$suite" == accounting || "$suite" == exchange ]]
if [[ ${2:-} == --restore-only ]]; then
  # Reuse only the stopped, private fixture from the same CI case.
  [[ "$PWD" == */.local/v934-* && -e .local/test/data/PG_VERSION ]]
else
  [[ $# -le 1 && ! -e .local/test ]]
  NBBH_RECOVERY_CONTROLS=1 bash scripts/identity-test.sh "$suite"
fi
test ! -e .local/test/data/postmaster.pid
export PATH="$PWD/node_modules/@embedded-postgres/linux-x64/native/bin:$PATH"
copy=$(mktemp -d "$PWD/.local/fulfilment-recovery-XXXXXX")
trap 'if [ -e "$copy/data/postmaster.pid" ]; then pg_ctl -D "$copy/data" stop -m fast -t 120; fi' EXIT
tar -C .local/test -cf - data | tar -C "$copy" -xf -
pg_ctl -D "$copy/data" -l "$copy/recovery.log" -o "-h 127.0.0.1 -p 55433 -c unix_socket_directories=''" start
DATABASE_URL="postgresql://nbbh:$(cat .local/test/pass)@127.0.0.1:55433/nbbh_test"
export DATABASE_URL
if [[ "$suite" == routing ]]; then
  mkdir -m 700 "$copy/documents"
  tar -C .local/test/route-files -cf - . | tar -C "$copy/documents" -xf -
  node scripts/document-check.mjs "$copy/documents" >"$copy/document-check.json"
  cmp .local/test/route-summary.json "$copy/document-check.json"
  echo "PASS independent route document restore matches original evidence and restored database"
  if [[ ${NBBH_ENCRYPT_DOCUMENTS:-} == 1 ]]; then
    python3 -B tests/unpack-documents.py
    bash tests/document-archive.sh
  fi
fi
SUITE="$suite" node --input-type=module <<'JS'
import assert from "node:assert/strict";
import pg from "pg";
const db = new pg.Client({connectionString:process.env.DATABASE_URL});
await db.connect();
try {
  if(process.env.SUITE==="controls"){
    const evidence=await db.query(`select o.outcome,o.differences,d.accepted,o.maker<>d.reviewer independent
      from edition_observations o join edition_decisions d on d.observation=o.id
      where o.recipe='A-5-Hindi' and o.sku='BK3' and o.evidence->>'copyRef'='Library 001'`);
    assert.deepEqual(evidence.rows,[{outcome:"INCOMPLETE",differences:["missingEdition"],accepted:false,independent:true}]);
    console.log("PASS restored incomplete historical edition and independent decision");
    const {rows}=await db.query(`select s.maker, v.reviewer, v.approved,s.report->>'label' as label,
      v.opening,v.closing from statement_snapshots s join statement_verifications v using(id)
      where s.report->>'code'='CARRY' order by v.approved desc`);
    assert.deepEqual(rows.map(r=>r.approved),[true,false]);
    assert.equal(rows[1].label,"Prior name");
    for(const r of rows){
      assert.notEqual(r.maker,r.reviewer);
      assert.equal(r.opening,"0");
      assert.equal(r.closing,"0");
    }
    console.log("PASS restored approved and rejected snapshots with independent reviewers");
  }else if(process.env.SUITE==="guest-service"){
    const {rows:[r]}=await db.query(`select
      (select count(*)::int from payment_evidence) as callbacks,
      (select count(*)::int from payment_return_checks) as checks,
      (select count(*)::int from guest_refunds) as refunds,
      (select count(*)::int from counter_replacements where difference=0) as equal,
      (select count(*)::int from exchange_tenders where returned>0) as change`);
    for(const [field,count] of Object.entries(r))assert.ok(count>0,field);
    console.log("PASS restored payment evidence, verified repayment, guest payouts, even exchange and change",r);
  }else if(process.env.SUITE==="routing"){
    assert.equal((await db.query("select from trade t where t.reference='WH-SWAP59' and t.stock_from='warehouse' and t.authority='AGENT59' and not exists(select from route_payables p where p.trade_id=t.id)")).rowCount,1);
    assert.equal((await db.query("select from procurement where reference='CANCEL59' and quantity=0 and cancelled_quantity=2 and matched_at is not null")).rowCount,1);
    assert.equal((await db.query("select from trade t join exposure e using(id) where t.reference='ROUTE59' and t.stock_from='warehouse' and e.custody=1000 and e.outstanding=16000")).rowCount,1);
    assert.equal((await db.query("select from collection_reviews where approved")).rowCount,6);
    assert.deepEqual((await db.query("select p.publisher,p.remaining::int from route_payables p join trade t on t.id=p.trade_id where t.reference='MULTI60' order by publisher")).rows,[{publisher:"P6",remaining:0},{publisher:"P7",remaining:6000}]);
    assert.equal((await db.query("select from current_route_terms where reference='STOP60' and cardinality(methods)=0")).rowCount,1);
    assert.equal((await db.query("select from mapped_route_lines m join trade t on t.id=m.trade_id where t.reference='REMAP61' and original='P6' and m.publisher='P7' and m.revision=1")).rowCount,1);
    assert.equal((await db.query("select from route_identities where authority='SECOND60' and disabled and not valid")).rowCount,1);
    console.log("PASS restored original and corrected publisher, reviewed evidence and disabled representative");
    console.log("PASS restored publisher portions, selective reversal and suspended authority");
    assert.equal((await db.query("select from exposure where reference='DIRECT59' and custody=15000 and offset_amount=20000 and outstanding=5000")).rowCount,1);
    console.log("PASS restored warehouse delivery, signed reversal balances and cancelled header line");
  }else if(process.env.SUITE==="profit"){
    assert.equal((await db.query("select from supplier_parts where reference='SPREVERSE'")).rowCount,2);
    assert.equal((await db.query("select from allocation_register where reference in ('PART-A','PART-B') and state='APPROVED'")).rowCount,2);
    console.log("PASS restored split supplier sources and both partial evidence approvals");
    assert.equal((await db.query("select from supplier_variances where reference='RELINK1' and delta=1001")).rowCount,1);
    assert.equal((await db.query("select from sale_cost_reviews where posting is not null")).rowCount,4);
    assert.equal((await db.query("select from sale_cost_gaps")).rowCount,0);
    console.log("PASS restored supplier link, credit-adjusted cost and four reviewed journal repairs");
    assert.equal((await db.query("select * from commission_transfers where state='PAID'")).rowCount,3);
    assert.equal((await db.query("select from commission_positions where net=5000 and recovered=2600 and gross=7600")).rowCount,1);
    assert.equal((await db.query("select from school_directory where code='TRUST' and academic_year=2026 and event='B'")).rowCount,1);
    assert.equal((await db.query("select * from accounting_register where reference='REV1' and \"balancePaise\"=3000")).rowCount,1);
    assert.equal((await db.query("select * from commission_transfers where state='CANCELLED'")).rowCount,2);
    assert.equal((await db.query("select * from event_cost_results where loc='B' and contribution=5012000")).rowCount,1);
    assert.equal((await db.query("select * from event_cost_results where loc='C' and contribution=30000 and margin=17.65")).rowCount,1);
    assert.equal((await db.query("select * from bank_register where reference='BANK001' and state='MATCHED'")).rowCount,1);
    assert.equal((await db.query("select from bank_register where reference in ('UPDATED-BANK','NEW-RECEIPT','REC01','REC02') and state='MATCHED'")).rowCount,3);
    assert.equal((await db.query("select from commission_receipts where proof='NEW-RECEIPT' and amount=1000")).rowCount,1);
    assert.equal((await db.query("select from school_invoices where reference='V09ROUTE' and event='B'")).rowCount,1);
    assert.equal((await db.query("select from school_invoices where reference='DIRECT28' and event='A'")).rowCount,1);
    console.log("PASS restored recovery receipt corrections, school accounts, direct and routed links");
    console.log("PASS restored revised agreement, paid transfers, cancellations and remaining commission, bank corrections, recoveries and academic year links");
  }else if(process.env.SUITE==="attribution"){
    assert.equal((await db.query("select * from landed_goods where credits=7000 and units=2")).rowCount,1);
    assert.equal((await db.query("select * from landed_goods where units=0 and credits=13600 and landed=901")).rowCount,1);
    // SCH101 was superseded. FREEEST releases the whole voucher before FIXEST
    // removes the later estimate. The earlier EST101 still contributes 400.
    const history=await db.query(`select p.source_amount-sum(c.amount) as remaining,
      sum(c.amount) filter(where c.event='A' and c.kind='DIRECT') as direct
      from cost_plans p join cost_parts c on c.plan=p.id join cost_reviews r on r.plan=p.id
      where p.reference='SCH101' and r.approved group by p.id`);
    assert.deepEqual(history.rows,[{remaining:"101",direct:"600"}]);
    assert.equal((await db.query(`select from expense_pool e join effective_costs p on p.id=e.plan
      where e.reference='COST01' and p.reference='FREEEST' and e.assigned=0 and e.remaining=1001`)).rowCount,1);
    assert.equal((await db.query(`select from event_cost_results where loc='A' and contribution=-400
      and "estimatedPaise"=400 and "actualPaise"=0`)).rowCount,1);
    console.log("PASS restored supplier credit, historical allocation, released voucher and corrected school contribution");
  }else if(process.env.SUITE==="shift-control"){
    assert.equal((await db.query("select * from payout_register where state='PAID' and reference='EXPENSE1'")).rowCount,1);
    assert.equal((await db.query("select * from shift_control where status='SIGNED' and discrepancy and counted=60000 and latest=70000")).rowCount,1);
    console.log("PASS restored authorized payment, investigation, first count, recount and independent sign-off");
  }else if(process.env.SUITE==="custody"){
    assert.equal((await db.query("select * from drawer_counts where attempt=2 and total=40000")).rowCount,1);
    assert.equal((await db.query("select * from cash_handover where accepted")).rowCount,2);
    assert.equal((await db.query("select * from reversal_totals where principal=25000 and unused=3000")).rowCount,1);
    assert.equal((await db.query("select * from deposit_register where approved")).rowCount,1);
    console.log("PASS restored cash custody, deposit, recounts and three partial reversals");
  }else if(process.env.SUITE==="bank-changes"){
    assert.equal((await db.query("select * from bank_register where reference='PART-A' and state='REVERSED'")).rowCount,1);
    assert.equal((await db.query("select * from current_routes where account='FIXED' and revision=2")).rowCount,1);
    assert.equal((await db.query("select * from bank_reversals where refund=60")).rowCount,1);
    console.log("PASS restored reversed allocation, corrected route and bank fee refund");
  }else if(process.env.SUITE==="costing"){
    assert.equal((await db.query("select * from bank_fees")).rowCount,3);
    assert.equal((await db.query("select * from bank_routes")).rowCount,5);
    assert.equal((await db.query("select * from cost_history where units=-1 and unit_cost=35000")).rowCount,1);
    assert.equal((await db.query("select * from purchase_costs where term is not null")).rowCount,3);
    console.log("PASS restored bank mappings, fee journals, historical refund cost and purchase terms");
  }else if(process.env.SUITE==="accounting"){
    const {rows}=await db.query("select reference, \"commissionPaise\" from accounting_register where reference in ('FEE-A','FEE-B') order by reference");
    assert.deepEqual(rows,[{reference:"FEE-A",commissionPaise:7500000},{reference:"FEE-B",commissionPaise:9500000}]);
    assert.equal((await db.query("select * from bank_claims")).rowCount,2);
    assert.equal((await db.query("select * from closed_periods")).rowCount,1);
    console.log("PASS restored grouped settlement, locked period and adjusted commissions");
  }else if(process.env.SUITE==="exchange"){
    const {rows}=await db.query(`select reference,state from bank_register where reference in ('UTR-1','UTR-REV','SHARED-REF') order by reference`);
    assert.deepEqual(rows,[{reference:"SHARED-REF",state:"AMBIGUOUS"},{reference:"UTR-1",state:"MATCHED"},{reference:"UTR-REV",state:"MATCHED"}]);
    const exchange=await db.query("select policy, \"appliedPaise\" from action_details where reference='EX-B'");
    assert.deepEqual(exchange.rows,[{policy:"FLEX",appliedPaise:10000}]);
    console.log("PASS restored policy snapshot, exchange allocation, unmatched ambiguity and verified UPI reversal");
  }else if(process.env.SUITE==="customer-actions"){
    const {rows}=await db.query(`select reference,state from customer_action_status where reference in
      ('RESERVED','UNDO-PAYMENT','RMA','HOLD') order by reference`);
    assert.deepEqual(rows,[
      {reference:"HOLD",state:"PAID"},{reference:"RESERVED",state:"AUTHORIZED"},
      {reference:"RMA",state:"POSTED"},{reference:"UNDO-PAYMENT",state:"POSTED"}
    ]);
    assert.equal((await db.query("select remaining from customer_balances where reference='EXCESS'")).rows[0].remaining,"3000");
    assert.equal((await db.query("select units from stock where loc='shop#inspection' and sku='BK5'")).rows[0].units,1);
    console.log("PASS restored damaged copy, reversed payment, completed refund and authorized unpaid balance");
  }else if(process.env.SUITE==="receivables"){
    const {rows}=await db.query(`select reference, state, remaining::text from customer_balances
      where reference in ('PREPAY','RECOVERY-PENDING','POST-PAID','UNAPPLIED') order by reference`);
    assert.deepEqual(rows,[
      {reference:"POST-PAID",state:"POSTED",remaining:"500000"},
      {reference:"PREPAY",state:"POSTED",remaining:"10000"},
      {reference:"RECOVERY-PENDING",state:"PENDING",remaining:"0"},
      {reference:"UNAPPLIED",state:"POSTED",remaining:"200000"}
    ]);
    console.log("PASS restored unused bank payments, customer credit and an unposted allocation");
  }else{
  const {rows} = await db.query(`select w.state,w.customer_order,r.amount,l.remaining,t.reference,t.confirmed_by
    from current_requests w join credit_reserved r on r.request_id=w.id
    join credit_remaining l on l.request_id=w.id join credit_deliveries d on d.request_id=w.id
    join trade t on t.id=d.invoice_id where w.reference='RECOVERY-PO'`);
  assert.deepEqual(rows,[{state:"PARTIAL",customer_order:"PO-RECOVERY-PO",amount:"20000",remaining:1,
    reference:"RECOVERY-DEL",confirmed_by:null}]);
  console.log("PASS restored partial order, unposted invoice, outstanding credit hold and remaining quantity");
  }
} finally { await db.end(); }
JS
expected=$(node -p 'require("./.local/test/ledger-control.json").controlDigest')
NBBH_SOURCE_CONTROL_SHA256="$expected" node scripts/reconcile.mjs --verify-sequences
echo "PASS restored $suite ledger and stable reconciliation controls match"
