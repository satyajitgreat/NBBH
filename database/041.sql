-- A returned line can contain both actual copies and a shortage. Assign each
-- independently to the origin on the same commit as the warehouse receipt.
create table return_tasks(
 id uuid primary key default gen_random_uuid(),
 transfer_id uuid not null references delivery_returns,
 sku text not null references products,
 pool text not null check(pool in ('quarantine','shortage')),
 quantity int not null check(quantity>0),
 unique(transfer_id,sku,pool)
);
create view expected_return_tasks as
 select r.transfer_id,j->>'skuId' sku,v.pool,v.quantity
 from delivery_returns r join sealed_transfers t on t.id=r.transfer_id join bags b on b.id=t.bag
 cross join lateral jsonb_array_elements(b.items) j
 cross join lateral jsonb_array_elements(r.counted) k
 cross join lateral (values ('quarantine',(k->>'quantity')::int),
 ('shortage',(j->>'quantity')::int-(k->>'quantity')::int)) v(pool,quantity)
 where j->>'skuId'=k->>'skuId' and v.quantity>0;

create function assign_return_tasks() returns trigger language plpgsql as $$
begin
 insert into return_tasks(transfer_id,sku,pool,quantity)
 select transfer_id,sku,pool,quantity from expected_return_tasks where transfer_id=new.transfer_id;
 return new;
end $$;
create trigger assign_inventory after insert on delivery_returns
 for each row execute function assign_return_tasks();
-- Older returns have already moved stock. Enqueue them without a second movement.
insert into return_tasks(transfer_id,sku,pool,quantity)
 select transfer_id,sku,pool,quantity from expected_return_tasks;

create table return_searches(
 id uuid primary key, task uuid not null references return_tasks,
 actor text not null references users, place text not null, reason text not null,
 created timestamptz not null default clock_timestamp(), unique(id,task)
);
create index searches_by_task on return_searches(task);
alter table inspection_cases drop constraint inspection_cases_origin_check;
alter table inspection_cases add constraint inspection_cases_origin_check
 check(origin in ('LOOSE','CUSTOMER_RETURN','PUBLISHER_RETURN','DELIVERY_RETURN','RECOVERED'));
create table return_inspections(
 inspection uuid primary key references inspection_cases, task uuid not null references return_tasks,
 search uuid, barcode text not null, condition text not null check(condition in ('GOOD','DAMAGED')),
 foreign key(search,task) references return_searches(id,task)
);
create index inspections_by_task on return_inspections(task);
-- Unrecovered copies stay in suspense until a second person approves a loss.
create table return_losses(
 id uuid primary key, task uuid not null references return_tasks,
 search uuid not null, foreign key(search,task) references return_searches(id,task),
 quantity int not null check(quantity>0), cost bigint not null check(cost>0),
 actor text not null references users, reason text not null,
 created timestamptz not null default clock_timestamp()
);
create index losses_by_task on return_losses(task);
create table return_loss_reviews(
 loss uuid primary key references return_losses, reviewer text not null references users,
 approved boolean not null, reason text not null, created timestamptz not null default clock_timestamp()
);
do $$ declare t text; begin
 foreach t in array array['return_tasks','return_searches','return_inspections','return_losses','return_loss_reviews'] loop
  execute format('create trigger immutable before update or delete on %I for each row execute function immutable_record()',t);
 end loop;
end $$;

create view return_balances as
 select q.*,t.origin, t.reference dispatch,r.reference receipt,r.created returned,
 q.pool||':'||q.transfer_id bin,
 q.quantity-i.moved-l.approved remaining,
 i.moved,i.pending,i.restocked,i.damaged,i.damage_paise,i.publisher,
 l.approved lost,l.loss_paise,l.proposed,
 (1+i.n+l.n+l.reviews+(select count(*) from return_searches h where h.task=q.id))::int version
 from return_tasks q join sealed_transfers t on t.id=q.transfer_id
 join delivery_returns r on r.transfer_id=q.transfer_id
 cross join lateral (
  select count(*) n,coalesce(sum(c.quantity),0)::int moved,
   coalesce(sum(c.quantity) filter(where c.state='INSPECTION'),0)::int pending,
   coalesce(sum(c.quantity) filter(where c.state='RESTOCKED'),0)::int restocked,
   coalesce(sum(c.quantity) filter(where c.state='WRITTEN_OFF'),0)::int damaged,
   coalesce(sum(c.quantity*c.cost) filter(where c.state='WRITTEN_OFF'),0) damage_paise,
   coalesce(sum(c.quantity) filter(where c.outcome='RETURN'),0)::int publisher
  from return_inspections ri join inspection_status c on c.id=ri.inspection where ri.task=q.id
 ) i cross join lateral (
  select count(*) n,count(v.loss) reviews,coalesce(sum(f.quantity) filter(where v.approved),0)::int approved,
   coalesce(sum(f.quantity*f.cost) filter(where v.approved),0) loss_paise,
   coalesce(sum(f.quantity) filter(where v.loss is null),0)::int proposed
  from return_losses f left join return_loss_reviews v on v.loss=f.id where f.task=q.id
 ) l;
