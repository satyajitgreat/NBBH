import { shiftDrift } from "../../packages/shiftEvidence.js";
import { type DB, check } from "./core.js";

// Follow the invoice graph, including refunds of replacements. UNION prevents
// duplicate invoices being counted if historical links are repeated.
export async function familyReturns(db:DB, invoice:string, school:string) {
  const rows = await db.all(`with recursive chain(id) as (
    select $1::uuid
    union
    select p.invoice from chain c join refunds f on f.invoice=c.id
    join counter_replacements p on p.request=f.id join invoices i on i.id=p.invoice and i.loc=$2
  )
  select h.id,h.sku,h.qty quantity,h."refundPaise" "returnPaise",src.number::text "originalNumber",
    case when w.request is not null then 'WITHDRAWN' else h.state end state,
    h.replacement,i.number::text "replacementNumber",h."differencePaise",i.total::float8 "replacementPaise",
    p.remaining + (select coalesce(sum(ic.quantity),0)::int from counter_inspections ci
      join inspection_cases ic on ic.id=ci.inspection
      where ci.request=f.id and not exists(select from inspection_decisions d where d.case_id=ic.id)) "pendingInspection",f.approved is not null posted,
    (proof.request is not null) paid,s.closed,sc.status,
    (s.uid=f.uid and s.loc=$2 and f.approved<>f.uid and
      (s.closed is null or (sc.latest=sc.expected and not ${shiftDrift} and sc.status in ('READY','SIGNED'))) and
      p.remaining between 0 and f.qty and
      exists(select from moves m where m.source=f.id::text and m.loc=$2||'#inspection' and m.sku=f.sku and m.units=f.qty) and
      rc.units=f.qty and rc.valid and
      j.refund=f.amount and j.restored=rc.cost and
      case when h.replacement is null then i.id is null else
        i.shift=s.id and i.uid=s.uid and i.total=x.total and i.total-f.amount=h."differencePaise"
        and i.items#>>'{0,items,0,skuId}'=h.replacement
        and exists(select from receipts r where r.intent=i.intent and r.loc=$2 and r.shift=s.id
          and r.amount=i.total and r.card=0 and r.tender=i.total)
        and exists(select from moves m where m.source=i.id::text and m.loc=$2 and m.sku=h.replacement and m.units=-f.qty)
        and j.sale=i.total and j.cost=(select sum(units*unit_cost) from cost_history
          where invoice=i.id and sku=h.replacement and basis='COUNTER' having sum(units)=f.qty)
        and case when h."differencePaise">0 then e.tendered-e.returned=h."differencePaise"
          else e.request is null end
      end) valid
  from chain c join invoices src on src.id=c.id and src.loc=$2
  join refunds f on f.invoice=c.id join counter_return_status h on h.id=f.id
  left join counter_exchanges x on x.request=f.id
  left join invoices i on i.id=h."replacementInvoice" and i.loc=$2
  left join counter_payment_proofs proof on proof.request=f.id
  left join exchange_tenders e on e.request=f.id
  left join counter_withdrawals w on w.request=f.id
  left join counter_pending p on p.request=f.id
  left join shifts s on s.id=coalesce(f.paying_shift,src.shift)
  left join shift_control sc on sc.id=s.id
  cross join lateral (
    select -sum(r.units) units,-sum(r.units*r.unit_cost) cost,
      bool_and(o.invoice=r.invoice and o.sku=r.sku and o.unit_cost=r.unit_cost) valid
    from cost_history r join cost_history o on o.id=r.original
    where r.invoice=src.id and r.sku=f.sku and r.source=f.id::text and r.basis='RETURN'
  ) rc
  cross join lateral (
    select sum(amount) filter(where source=f.id::text and debit='Sales' and credit='Cash') refund,
      coalesce(sum(amount) filter(where source=f.id::text and debit='Inventory' and credit='COGS'),0) restored,
      sum(amount) filter(where source=i.id::text and debit='Cash' and credit='Sales') sale,
      coalesce(sum(amount) filter(where source=i.id::text and debit='COGS' and credit='Inventory'),0) cost
    from journal where loc=$2 and source in (f.id::text,i.id::text)
  ) j
  order by src.at,h.expires,h.id`,invoice,school);
  return rows.map(({posted,valid,paid,closed,status,...r})=>{
    const cash = posted ? (r.replacementPaise ?? 0) - r.returnPaise : 0;
    check(Number.isSafeInteger(cash),"REPORT_VALUE_LIMIT");
    const reconciliation = !posted
      ? (["DECLINED","WITHDRAWN","EXPIRED"].includes(r.state) ? "Inactive" : "Pending")
      : !valid || paid !== (cash < 0) ? "Review"
      : !closed || status!=="SIGNED" || r.pendingInspection!==0 ? "Pending" : "Match";
    return {...r,posted,cashPaise:cash,reconciliation};
  });
}
