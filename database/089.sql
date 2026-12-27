-- Independent attestation of cash already handed over. No money moves here.
create table payout_attestations(
 id uuid primary key default gen_random_uuid(),request uuid not null references refunds,
 reference text not null,amount bigint not null check(amount>0),proposer text not null references users,
 reason text not null,created timestamptz not null default clock_timestamp()
);
create index payout_request on payout_attestations(request);
create table payout_decisions(
 proposal uuid primary key references payout_attestations,reviewer text not null references users,
 approved boolean not null,evidence text not null,reason text not null,recorded timestamptz not null default clock_timestamp()
);
create trigger freeze_attestation before update or delete on payout_attestations for each row execute function immutable_record();
create trigger freeze_payout_decision before update or delete on payout_decisions for each row execute function immutable_record();
alter table counter_payment_proofs add column attestation uuid unique references payout_decisions;
create view payout_history as
 select h.*,p.id "attestationId",p.proposer,p.reason "attestationReason",p.reference "proposedProof",
 d.reviewer "attestedBy",d.approved "attestationApproved",d.reason "reviewReason",d.evidence "reviewEvidence"
 from counter_service_history h
 left join lateral (select * from payout_attestations a where a.request=h.id order by a.created desc,a.id limit 1) p on true
 left join payout_decisions d on d.proposal=p.id;
