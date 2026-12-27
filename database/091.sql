-- Evidence of completed external repayment, never a request to move money.
alter table payment_cases drop constraint payment_cases_action_check;
alter table payment_cases add constraint payment_cases_action_check check(action in
 ('ESCALATE','NO_DEBIT','BANK_MATCHED','REVERSAL_VERIFIED','EXTERNAL_RETURN'));
create table payment_return_checks(
 case_id uuid primary key references payment_decisions, independent_proof text unique not null,
 amount bigint not null check(amount>0),checked timestamptz not null default clock_timestamp()
);
create trigger retain_return_check before update or delete on payment_return_checks for each row execute function immutable_record();
