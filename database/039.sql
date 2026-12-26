-- Historical credit invoices used a single SKU at an integral paise rate.
create table trade_lines(
 trade_id uuid references trade, sku text references products, quantity int not null check(quantity>0),
 unit_paise bigint not null check(unit_paise>0),cost_paise bigint not null check(cost_paise>0),
 primary key(trade_id,sku)
);
insert into trade_lines select id,sku,quantity,invoice/quantity,cost/quantity from trade;
do $$ begin
 if exists(select from trade where invoice%quantity<>0 or cost%quantity<>0)
 then raise exception 'Non-integral legacy trade rates require review'; end if;
end $$;
create trigger keep_trade_lines before update or delete on trade_lines for each row execute function immutable_record();
create view trade_totals as
 select trade_id,sum(quantity) units,sum(unit_paise*quantity) billed,sum(cost_paise*quantity) costs,
 jsonb_agg(jsonb_build_object('skuId',sku,'quantity',quantity,'unitPaise',unit_paise,'costPaise',cost_paise) order by sku) as lines
 from trade_lines group by trade_id;
