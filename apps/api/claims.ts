import { check, uuid, type DB } from "./core.js";
export async function claims(
  db: DB,
  op: string,
  a: any,
  id: string,
  b: any,
  v: number,
  key: string,
) {
  const { all, one } = db;
  if (op === "recordClaim") {
    check(a.paired, "PAIRED_DEVICE_REQUIRED", 403);
    check(b.claimId === key, "CLAIM_KEY_REQUIRED", 422);
    const grant = await one(
      "select issued<=$6::timestamptz and expires>$6::timestamptz as in_window from offline_grants where id=$1 and device=$2 and uid=$3 and loc=$4 and shift=$5 for share",
      id,
      a.device,
      a.uid,
      a.loc,
      b.shiftId,
      b.observed,
    );
    check(grant, "FORBIDDEN", 403);
    const observed = Date.parse(b.observed);
    check(
      grant.in_window && observed <= Date.now() + 30000,
      "CLOCK_OR_LEASE_INVALID",
      422,
    );
    check(
      await one(
        "insert into counter_claims(id,grant_id,reference,amount,observed) values($1,$2,$3,$4,$5) on conflict do nothing returning id",
        b.claimId,
        id,
        b.reference,
        b.amountPaise,
        b.observed,
      ),
      "CLAIM_EXISTS",
    );
    return { id: b.claimId, state: "UNVERIFIED" };
  }
  if (op === "claimDesk")
    return {
      items:
        await all(`select c.*,coalesce(h.history,'[]'::jsonb) history from counter_claim_status c
 left join lateral(select jsonb_agg(jsonb_build_object('revision',f.revision,'maker',f.maker,'reason',f.reason,'action',f.action,'proof',f.proof,'reviewer',k.reviewer,'decision',k.decision) order by f.revision desc) history from claim_findings f join claim_checks k on k.finding=f.id where f.claim=c.id and not k.approved) h on true
 order by c.approved is true,c.received,c.id`),
    };
  const original = await one(
    "select reference from counter_claims where id=$1 for update",
    id,
  );
  check(original, "NOT_FOUND", 404);
  await one(
    "select pg_advisory_xact_lock(hashtextextended($1,87087))",
    original.reference,
  );
  const row = await one("select * from counter_claim_status where id=$1", id);
  check(row.version === v, "STALE_VERSION", 412);
  check(row.approved !== true, "ALREADY_DECIDED");
  if (op === "proposeClaim") {
    check(!row.finding || row.approved === false, "CASE_EXISTS");
    check((b.action === "DUPLICATE") === !!b.related, "CHECK_DUPLICATE", 422);
    if (b.related)
      check(
        await one(
          `select from counter_claim_status where id=$1 and reference=$2 and "amountPaise"=$3 and approved and action<>'DUPLICATE'`,
          b.related,
          row.reference,
          row.amountPaise,
        ),
        "CHECK_DUPLICATE",
      );
    check(b.proof !== row.reference, "INDEPENDENT_PROOF_REQUIRED", 422);
    await all(
      "insert into claim_findings(id,claim,revision,maker,action,related,proof,reason) values($1,$2,$3,$4,$5,$6,$7,$8)",
      uuid(),
      id,
      v,
      a.uid,
      b.action,
      b.related,
      b.proof.toUpperCase(),
      b.reason,
    );
    return { id, version: v + 1 };
  }
  check(row.finding && row.approved === null, "ALREADY_DECIDED");
  check(row.maker !== a.uid, "INDEPENDENT_REVIEW", 403);
  check(
    await one(
      "insert into claim_checks(finding,reviewer,approved,decision,proof,reference) values($1,$2,$3,$4,$5,$6) on conflict do nothing returning finding",
      row.finding,
      a.uid,
      b.approve,
      b.reason,
      b.approve ? row.proof : null,
      b.approve && row.action !== "DUPLICATE" ? row.reference : null,
    ),
    "CLAIM_EVIDENCE_USED",
  );
  return { id, version: v + 1 };
}
