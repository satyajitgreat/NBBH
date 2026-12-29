import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import pg from "pg";
import { target } from "../database/target.mjs";
import { call } from "../packages/api-client/index.ts";
import { verifyPacked, verifyDispatch } from "./openings.mjs";
if (process.env.APP_ENV !== "test") throw Error("Only synthetic school routes");
const port = process.env.PORT || "4100";
assert.match(port, /^[1-9][0-9]{0,4}$/);
assert.ok(Number(port) <= 65535);
const base = "http://127.0.0.1:" + port;
const db = new pg.Client(target().config);
await db.connect();
after(() => db.end());
const users = JSON.parse(readFileSync(".local/test/users.json", "utf8"));
const user = "bags-" + randomUUID(),
  school = "B";
users[user] = randomBytes(24).toString("hex");
await db.query(
  "insert into users(uid,role,loc,device,password) values($1,'WAREHOUSE',$2,$3,$4)",
  [
    user,
    school,
    randomUUID(),
    scryptSync(users[user], user, 32).toString("hex"),
  ],
);
async function login(userId) {
  const { token } = await call("login", {
    base,
    body: { userId, password: users[userId] },
  });
  return (op, body = {}, row = {}, key = randomUUID()) =>
    call(op, { base, token, body, id: row.id, version: row.version, key });
}
const [admin, other, station, receiver] = await Promise.all(
  ["admin", "controller", user, "warehouse"].map(login),
);
const propose = (destinations, previous = null) =>
  admin("proposeSchoolRoute", {
    school,
    previous,
    destinations,
    checked: true,
    reason: "School instruction checked",
  });
const decide = (row, actor = other, approve = true, key) =>
  actor(
    "decideSchoolRoute",
    { approve, reason: "Reviewed delivery register", checked: true },
    row,
    key,
  );
const policy = async () =>
  (await admin("schoolRoutes")).schools.find((x) => x.id === school);
const deny = (action, code) => assert.rejects(action, { code });
test("Physical destination must still be approved at dispatch and cannot be removed mid-delivery", async () => {
  await deny(station("schoolRoutes"), "FORBIDDEN");
  await deny(propose(["warehouse", "warehouse"]), "INVALID_RECEIVING_POINT");
  await deny(propose(["unknown"]), "INVALID_RECEIVING_POINT");
  await deny(propose([school]), "INVALID_RECEIVING_POINT");
  const request = await propose(["shop"]);
  // Pausing a station must not hide its first pending proposal from reviewers.
  await db.query("update events set active=false where id=$1",[school]);
  try {
    assert.equal((await policy()).routeId,null);
    const pending = (await admin("schoolRoutes")).requests.find(r => r.id === request.id);
    assert.equal(pending.school,school);
    assert.equal(pending.approved,null);
  } finally {
    await db.query("update events set active=true where id=$1",[school]);
  }
  await deny(decide(request, admin), "INDEPENDENT_REVIEW");
  await deny(propose(["warehouse"]), "REVIEW_PENDING");
  const key = randomUUID();
  const results = await Promise.all([
    decide(request, other, true, key),
    decide(request, other, true, key),
  ]);
  assert.ok(results.every((r) => r.status === "APPROVED"));
  await deny(decide(request), "ALREADY_REVIEWED");
  await deny(propose(["warehouse"]), "STALE_ROUTE");
  await deny(propose(["shop"], request.id), "ROUTE_UNCHANGED");
  const withdrawn = await propose(["warehouse"], request.id.toUpperCase());
  assert.equal((await decide({id:withdrawn.id.toUpperCase()}, admin, false)).status, "WITHDRAWN");
  assert.deepEqual((await policy()).destinations, ["shop"]);
  const {
    items: [bag],
  } = await station("bulkPack", {
    reason: "School route rehearsal",
    plans: [{ recipeId: "B-5-Hindi", quantity: 1 }],
    checked: true,
  });
  await verifyPacked(admin, bag.id);
  assert.deepEqual((await station("schoolFulfilment")).destinations, ["shop"]);
  assert.deepEqual((await station("packingHistory", {}, bag)).destinations, [
    "shop",
  ]);
  await deny(
    station("requestOpening", { bagId: bag.id, destination: "warehouse" }),
    "SCHOOL_DESTINATION_NOT_APPROVED",
  );
  const checked = await verifyDispatch(admin, station, bag.id, "shop");
  const command = {
    bagId: bag.id,
    seal: checked.seal,
    reference: randomUUID(),
    destination: "shop",
    expectedAt: new Date(Date.now() + 3600000).toISOString(),
    checked: true,
  };
  const suspended = await propose([], request.id);
  await decide(suspended);
  assert.deepEqual((await station("schoolFulfilment")).destinations, []);
  await deny(station("sendBag", command), "SCHOOL_DESTINATION_NOT_APPROVED");
  assert.equal(
    (await db.query("select loc from bags where id=$1", [bag.id])).rows[0].loc,
    school,
  );
  const updated = await propose(["warehouse", "shop"], suspended.id);
  await decide(updated);
  const remove = await propose(["warehouse"], updated.id);
  const shipped = await station("sendBag", command);
  await deny(decide(remove), "RECEIPT_OR_REPLACEMENT_PENDING");
  await receiver(
    "receiveBag",
    {
      reference: randomUUID(),
      bagId: bag.id,
      seal: checked.seal,
      checked: true,
    },
    shipped,
  );
  await decide(remove);
  assert.deepEqual((await policy()).destinations, ["warehouse"]);
  assert.equal(
    (
      await db.query(
        "select approved_route from sealed_transfers where id=$1",
        [shipped.id],
      )
    ).rows[0].approved_route,
    updated.id,
  );
  assert.equal(
    (await db.query("select * from school_route_drift")).rowCount,
    0,
  );
  await assert.rejects(
    db.query("delete from school_route_decisions where request=$1", [
      updated.id,
    ]),
    /Posted evidence/,
  );
});
