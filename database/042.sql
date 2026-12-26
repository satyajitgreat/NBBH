-- Each delivery has one invoice. An unposted delivery still consumes the order's credit.
alter table work_decisions drop constraint work_decisions_version_check,
 drop constraint work_decisions_state_check,
 add check(version>0), add check(state in
 ('APPROVED','REJECTED','CANCELLED','ACCEPTED','DELIVERED','PACKED','RESERVED','PARTIAL','RELEASED'));

create table credit_holds(
 request_id uuid primary key references work_requests,
 actor text not null references users, placed timestamptz not null default clock_timestamp()
);
create table credit_deliveries(
 invoice_id uuid primary key references trade, request_id uuid not null,
 version int not null, proof_key text, unique(request_id,proof_key),
 foreign key(request_id,version) references work_decisions,
 unique(request_id,version)
);
-- Pre-upgrade deliveries had no holds. Keep their original posting behaviour.
insert into credit_deliveries select invoice_id,request_id,version,upper(reason)
 from work_decisions where state='DELIVERED';
create trigger keep_hold before update or delete on credit_holds for each row execute function immutable_record();
create trigger keep_delivery before update or delete on credit_deliveries for each row execute function immutable_record();

create view credit_reserved as
 select h.request_id,w.detail->>'debtor' debtor,
 (w.detail->>'invoice')::bigint-coalesce((select sum(t.invoice)
 from credit_deliveries d join trade t on t.id=d.invoice_id
 where d.request_id=w.id and t.confirmed_by is not null),0) amount
 from credit_holds h join current_requests w on w.id=h.request_id where w.state<>'RELEASED';

create view credit_remaining as
 select w.id request_id,l->>'skuId' sku,(l->>'quantity')::int-coalesce((
 select sum(t.quantity) from credit_deliveries d join trade_lines t on t.trade_id=d.invoice_id
 where d.request_id=w.id and t.sku=l->>'skuId'),0)::int remaining
 from work_requests w cross join lateral jsonb_array_elements(w.detail->'lines') l where w.kind='QUOTE';
