-- Flag accepted evidence requiring urgent attention once per committed incident.
create function signal_payment_incident() returns trigger language plpgsql as $$
begin
 if tg_table_name='payment_conflicts' then
   insert into audit(op,ref,outcome) values('paymentConflict',new.event_id,'INCIDENT');
 elsif tg_table_name='payee_checks' then
   insert into audit(actor,loc,device,shift,op,ref,outcome)
   select new.cashier,p.loc,new.device,new.shift::text,'payeeMismatch',new.id::text,'INCIDENT' from payee_proposals p where p.id=new.proposal;
 end if;
 return new;
end $$;
create trigger alert_payment_conflict after insert on payment_conflicts for each row execute function signal_payment_incident();
create trigger alert_sign_mismatch after insert on payee_checks for each row when (not new.matched) execute function signal_payment_incident();
create index urgent_incidents on audit(id) where outcome='INCIDENT';
