create table quote_consents(
 order_id uuid not null references orders,quote uuid not null,owner text not null references users,
 version integer not null, digest text not null,detail jsonb not null,accepted_at timestamptz default now(),
 primary key(order_id,quote),unique(order_id,version)
);
create trigger preserve_consent before update or delete on quote_consents for each row execute function immutable_record();
-- Old unreserved requests lack a recorded digest. Let the family explicitly re-submit.
with changed as (
 update orders set state='REVISION_REQUIRED',claimant=null,deadline=null,version=version+1,
 detail=detail || jsonb_build_object('changeReason','Please confirm this request after the system update.','previous',jsonb_build_object('items',detail->'items','totalPaise',detail->'totalPaise','quoteId',detail->'quoteId'))
 where state in ('SUBMITTED','IN_REVIEW') returning id,event
)
insert into outbox(loc,op,resource) select event,'consentRequired',id::text from changed;
