import { check, type DB } from "./core.js";

const pickup = new Set([
  "pack",
  "proof",
  "handover",
  "inspectPickup",
  "inspectFamilyPickup",
  "issuePickup",
  "replacePickup",
]);
export async function permit(db: DB, op: string, b: any) {
  if (
    ["logout", "guestLogout", "stepUp", "changeGate", "reviewAlert"].includes(op) ||
    (op === "manageStaff" && b.action === "REVOKE")
  )
    return;
  const row = await db.one(
    "select mode from service_gate where singleton for share",
  );
  check(
    row?.mode === "OPEN" || (row?.mode === "PICKUP_ONLY" && pickup.has(op)),
    "SERVICE_PAUSED",
    503,
  );
}

export async function gate(
  db: DB,
  op: string,
  uid: string,
  id: string,
  v: number,
  b: any,
) {
  const change = op === "changeGate";
  const row = await db.one(
    "select * from service_gate where singleton" +
      (change ? " for update" : ""),
  );
  check(row, "GATE_UNAVAILABLE", 503);
  const devices =
    await db.all(`select id,uid,device,loc,state,expires,next_seq "nextSequence"
    from offline_grants where state<>'CLOSED' order by loc,uid,id`);
  if (!change)
    return {
      id: "global",
      version: row.revision,
      mode: row.mode,
      proposed: row.proposed,
      proposer: row.proposer,
      devices,
      history:
        await db.all(`select revision,actor,action,mode,prior_mode "priorMode",reason,evidence,recorded,jsonb_array_length(devices) "deviceCount",reconciled,devices_checked "devicesChecked"
     from service_gate_log order by revision desc limit 100`),
    };
  check(id === "global" && row.revision === v, "STALE_VERSION", 412);
  let mode = row.mode,
    proposed = null,
    proposer = null;
  if (b.action === "STOP") {
    check(mode !== "HOLD" || row.proposed, "ALREADY_PAUSED");
    mode = "HOLD";
  } else if (b.action === "REQUEST_OPEN" || b.action === "REQUEST_PICKUP") {
    proposed = b.action === "REQUEST_OPEN" ? "OPEN" : "PICKUP_ONLY";
    check(
      mode !== "OPEN" && mode !== proposed && !row.proposed,
      "INVALID_STATE",
    );
    proposer = uid;
  } else {
    check(row.proposed, "INVALID_STATE");
    check(row.proposer !== uid, "INDEPENDENT_REVIEW", 403);
    if (b.action === "ACCEPT") {
      check(
        b.reconciled && (!devices.length || b.devicesChecked),
        "INTEGRITY_REVIEW_REQUIRED",
        422,
      );
      mode = row.proposed;
    }
  }
  check(
    await db.one(
      `insert into service_gate_log(revision,actor,action,mode,prior_mode,reason,evidence,devices,reconciled,devices_checked)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict do nothing returning revision`,
      v + 1,
      uid,
      b.action,
      mode,
      row.mode,
      b.reason,
      b.evidence.toUpperCase(),
      JSON.stringify(devices),
      b.action === "ACCEPT" && !!b.reconciled,
      b.action === "ACCEPT" && !!b.devicesChecked,
    ),
    "PROOF_USED",
  );
  await db.all(
    "update service_gate set mode=$1,revision=revision+1,proposed=$2,proposer=$3 where singleton",
    mode,
    proposed,
    proposer,
  );
  return { id: "global", version: v + 1, mode };
}
