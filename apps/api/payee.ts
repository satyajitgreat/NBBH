import { check, digest, uuid, type DB } from "./core.js";
export async function payee(db: DB, op: string, a: any, id: string, b: any) {
  const { one, all } = db;
  if (op === "payeeDesk")
    return {
      items:
        await all(`select p.*,d.reviewer,d.approved,d.decision,exists(select from current_payees x where x.id=p.id) active
 from payee_proposals p left join payee_decisions d on d.proposal=p.id order by p.created desc`),
      incidents:
        await all(`select c.id,p.loc,c.cashier,c.device,c.checked,i.reviewer,i.reference,i.reason
 from payee_checks c join payee_proposals p on p.id=c.proposal left join payee_investigations i on i.incident=c.id
 where not c.matched order by (i.incident is null) desc,c.checked desc`),
    };
  const prior =
    op === "decidePayee"
      ? await one("select * from payee_proposals where id=$1", id)
      : op === "clearPayeeHold"
        ? await one("select * from payee_holds where id=$1", id)
        : null;
  if (["decidePayee", "clearPayeeHold"].includes(op))
    check(prior, "UNKNOWN_CASE");
  const loc = prior?.loc ?? b.locationId ?? a.loc;
  await all("select pg_advisory_xact_lock(hashtextextended($1,87077))", loc);
  const current = await one("select * from current_payees where loc=$1", loc);
  if (op === "proposePayee") {
    check(
      await one("select from users where role='CASHIER' and loc=$1", loc),
      "INVALID_LOCATION",
    );
    check((current?.id ?? null) === (b.previous?.toLowerCase() ?? null), "PAYEE_CHANGED", 412);
    const result = await one(
      "insert into payee_proposals(id,loc,previous,address,label,maker,reference,reason) values($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing returning id,1 version",
      uuid(),
      loc,
      b.previous,
      b.address.toLowerCase(),
      b.label,
      a.uid,
      b.reference.toUpperCase(),
      b.reason,
    );
    check(result, "PROOF_USED");
    return result;
  }
  if (op === "decidePayee") {
    check(prior.maker !== a.uid, "INDEPENDENT_REVIEW", 403);
    check(
      !b.approve || (current?.id ?? null) === prior.previous,
      "PAYEE_CHANGED",
      412,
    );
    check(
      await one(
        "insert into payee_decisions(proposal,reviewer,approved,decision) values($1,$2,$3,$4) on conflict do nothing returning proposal",
        id,
        a.uid,
        b.approve,
        b.reason,
      ),
      "ALREADY_DECIDED",
    );
    return { id, version: 2 };
  }
  if (op === "clearPayeeHold") {
    check(
      await one(
        "insert into payee_investigations(incident,reviewer,reference,reason) values($1,$2,$3,$4) on conflict do nothing returning incident",
        id,
        a.uid,
        b.reference.toUpperCase(),
        b.reason,
      ),
      "ALREADY_REVIEWED",
    );
    return { id, version: 2 };
  }
  check(a.shift, "SHIFT_CLOSED");
  if (!current) return { status: "UNCONFIGURED", proposal: null, label: null };
  const data = { proposal: current.id, label: current.label };
  const hold = await one("select from payee_holds where loc=$1", loc);
  if (op === "verifyPayee") {
    check(b.proposal.toLowerCase() === current.id, "PAYEE_CHANGED", 412);
    check(!hold, "PAYEE_BLOCKED");
    const observed = b.address.toLowerCase(),
      matched = observed === current.address;
    await all(
      "insert into payee_checks(id,proposal,shift,cashier,device,matched,observed_hash) values($1,$2,$3,$4,$5,$6,$7)",
      uuid(),
      current.id,
      a.shift,
      a.uid,
      a.device,
      matched,
      digest(observed),
    );
    return { ...data, status: matched ? "VERIFIED" : "BLOCKED" };
  }
  const checked = await one(
    `select from payee_checks c where proposal=$1 and shift=$2 and device=$3 and cashier=$4 and matched
 and not exists(select from payee_investigations i join payee_checks h on h.id=i.incident join payee_proposals p on p.id=h.proposal
 where p.loc=$5 and i.reviewed>=c.checked)`,
    current.id,
    a.shift,
    a.device,
    a.uid,
    loc,
  );
  return {
    ...data,
    status: hold ? "BLOCKED" : checked ? "VERIFIED" : "CHECK_REQUIRED",
  };
}
