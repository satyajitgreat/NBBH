-- Existing fully issued pickups retain invoice-order rounding. New and
-- partially issued tickets use each release's frozen quantities and net paise.
create table pickup_invoice_basis(invoice uuid primary key references pos_issues(invoice));
insert into pickup_invoice_basis select invoice from pos_issues;
create trigger retain_pickup_invoice_basis before update or delete on pickup_invoice_basis
 for each row execute function immutable_record();
