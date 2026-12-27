-- Seasonal settings are append-only approvals. The base policy becomes
-- effective again on expiry. Specific titles outrank category defaults.
create table seasonal_rules(
 id int generated always as identity (start with 1000000000) primary key,
 batch uuid not null references control_reviews, reference text unique not null,
 kind text not null check(kind in ('PLAN','CATEGORY')),loc text not null,code text not null,
 starts date not null,ends date not null,needed_by timestamptz not null,
 threshold integer not null,target integer not null,pack integer not null,minimum_order integer not null,
 protected integer not null,source text not null check(source in ('WAREHOUSE','PURCHASE')),
 lead_days integer not null,ceiling bigint not null,preferred text references publishers,
 check(ends>=starts and threshold between 0 and target and pack>0 and minimum_order>=0 and protected>=0 and lead_days>=0 and ceiling>0)
);
create index rule_lookup on seasonal_rules(loc,kind,code,ends);
create table retired_rules(
 rule integer primary key references seasonal_rules,batch uuid not null references control_reviews,reference text unique not null
);
create trigger retain_rules before update or delete on seasonal_rules for each row execute function immutable_record();
create trigger retain_retirement before update or delete on retired_rules for each row execute function immutable_record();
alter table policy add column origin text not null default 'BASE';
create view active_list_items as
 select distinct r.event loc,line->>'skuId' sku from published_recipes r join events e on e.id=r.event and e.active
 cross join lateral jsonb_array_elements(r.detail->'items') line join products b on b.sku=line->>'skuId';
create view planning_rules as select s.*,t.reference retirement,
 case when t.rule is not null then 'RETIRED' when s.starts>(now() at time zone 'Asia/Kolkata')::date then 'SCHEDULED'
 when s.ends<(now() at time zone 'Asia/Kolkata')::date then 'EXPIRED' else 'ACTIVE' end state
 from seasonal_rules s left join retired_rules t on t.rule=s.id;
create view effective_policy as
 select p.loc,p.sku,p.inbound,p.origin,coalesce(r.target,p.target) target,coalesce(r.pack,p.pack) pack,
 coalesce(r.minimum_order,p.minimum_order) minimum_order,coalesce(r.protected,p.protected) protected,
 coalesce(r.needed_by,p.needed_by) needed_by,coalesce(r.id,p.plan_version) plan_version,
 coalesce(r.threshold,0) threshold,r.reference seasonal,r.lead_days,r.source,r.ceiling,r.preferred,
 (coalesce(e.active,true) and (p.origin='BASE' or r.kind='PLAN' or l.sku is not null)) is true enabled
 from policy p join products b on b.sku=p.sku left join events e on e.id=p.loc
 left join active_list_items l on l.loc=p.loc and l.sku=p.sku
 left join lateral(select z.* from planning_rules z where z.loc=p.loc and z.state='ACTIVE'
 and ((z.kind='PLAN' and z.code=p.sku) or (z.kind='CATEGORY' and z.code=b.category)) order by (z.kind='PLAN') desc,z.id desc limit 1) r on true;
