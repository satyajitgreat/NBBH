-- Older swaps recorded only the signed difference. Preserve the evidence available then.
alter table counter_replacements add column require_cash_record boolean not null default false;
alter table counter_replacements alter column require_cash_record set default true;
create index guest_refund_reference on guest_refunds(upper(proof));
create function check_exchange_evidence() returns trigger language plpgsql as $$
begin
 if (new.difference>0) is distinct from exists(select from exchange_tenders e
    where e.request=new.request and e.tendered-e.returned=new.difference)
 or (new.difference<0) is distinct from exists(select from counter_payment_proofs p
   join refunds r on r.id=p.request where p.request=new.request and p.cashier=r.uid and p.attestation is null)
 then raise exception 'Exchange evidence mismatch'; end if;
 return new;
end $$;
create constraint trigger verify_exchange after insert on counter_replacements
 deferrable initially deferred for each row execute function check_exchange_evidence();
