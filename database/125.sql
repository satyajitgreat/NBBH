-- Immutable offers are separate from orders, commission agreements and postings.
create table school_quotation_copies (
  id uuid primary key default gen_random_uuid(),
  serial bigint generated always as identity unique,
  issued timestamptz not null default transaction_timestamp(),
  author text not null references users(uid),
  school_id text not null references events(id),
  offer jsonb not null,
  check (jsonb_typeof(offer) = 'object' and jsonb_typeof(offer->'lines') = 'array'),
  check (offer - array['school','year','lines','sets','listPaise','discountPaise',
    'salesPaise','eligiblePaise','commissionBps','commissionPaise','capPaise','basis'] = '{}'::jsonb)
);
create trigger immutable_school_quotation before update or delete on school_quotation_copies
  for each row execute function immutable_record();
