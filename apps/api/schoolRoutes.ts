import { check, hosted, type DB, uuid } from "./core.js";

export const routeOps = new Set([
  "schoolRoutes",
  "proposeSchoolRoute",
  "decideSchoolRoute",
]);

async function activeSites({ all }: DB) {
  const sites = await all(
    "select distinct loc from users where active and role='WAREHOUSE' order by loc",
  );
  return sites.map((r) => r.loc as string);
}

// This policy governs the first school delivery. Subsequent inventory
// transfers between locations retain their separate custody history.
export async function dispatchPolicy(db: DB, site: string) {
  const rule = await db.one(
    "select * from current_school_routes where school=$1",
    site,
  );
  const destinations = (await activeSites(db)).filter(
    (x) => x !== site && (rule ? rule.destinations.includes(x) : !hosted),
  );
  return {
    destinations,
    routeState: rule ? "APPROVED" : hosted ? "BLOCKED" : "TRAINING",
  };
}
export async function authoriseRoute(
  db: DB,
  recipe: string,
  from: string,
  to: string,
) {
  // The same school lock orders dispatch and policy changes. Recheck at send
  // even when the preceding physical opening passed before a policy change.
  const school = await db.one(
    "select e.id from events e join recipes r on r.event=e.id where r.id=$1 for share of e",
    recipe,
  );
  check(school, "INVALID_RECIPE");
  if (school.id !== from) return null;
  const route = await db.one(
    "select * from current_school_routes where school=$1",
    school.id,
  );
  check(
    route ? route.destinations.includes(to) : !hosted,
    "SCHOOL_DESTINATION_NOT_APPROVED",
  );
  return route?.id ?? null;
}

export async function schoolRoutes(
  db: DB,
  op: string,
  actor: string,
  b: any,
  id: string,
) {
  const { one, all } = db;
  if (op === "schoolRoutes") {
    return {
      sites: await activeSites(db),
      schools:
        await all(`select e.id,coalesce(e.name,e.id) name,c.id "routeId",coalesce(c.destinations,'{}') destinations
        from school_logistics e left join current_school_routes c on c.school=e.id
        where e.logistics or c.id is not null or exists(
          select from school_route_requests r where r.school=e.id
          and not exists(select from school_route_decisions d where d.request=r.id))
        order by e.name,e.id`),
      requests:
        await all(`select r.id,r.school,r.destinations,r.proposer,r.reason,r.created,
        d.reviewer,d.approved,d.reason "reviewNote",d.decided
        from school_route_requests r left join school_route_decisions d on d.request=r.id
        order by (d.request is null) desc,r.created desc,r.id`),
      requireApproval: hosted,
    };
  }
  const proposing = op === "proposeSchoolRoute";
  const request = proposing
    ? b
    : await one("select * from school_route_requests where id=$1", id);
  check(request, "ROUTE_REQUEST_NOT_FOUND", 404);
  if (!proposing) id = request.id;
  check(
    await one("select id from events where id=$1 for update", request.school),
    "INVALID_SCHOOL",
    422,
  );
  const previous = await one(
    "select id,destinations from current_school_routes where school=$1",
    request.school,
  );
  const pending = await one(
    `select r.id from school_route_requests r where r.school=$1
    and not exists(select from school_route_decisions d where d.request=r.id)`,
    request.school,
  );
  const sites = [...new Set<string>(request.destinations)].sort();
  const validate = async () => {
    check((previous?.id ?? null) === (request.previous?.toLowerCase() ?? null), "STALE_ROUTE", 412);
    const locations = await activeSites(db);
    check(
      sites.length === request.destinations.length &&
        sites.every((x) => x !== request.school && locations.includes(x)),
      "INVALID_RECEIVING_POINT",
      422,
    );
    check(
      !previous ||
        JSON.stringify(previous.destinations) !== JSON.stringify(sites),
      "ROUTE_UNCHANGED",
    );
    const outstanding = await one(
      `select t.id from sealed_transfers t join bags g on g.id=t.bag
      join recipes r on r.id=g.recipe where t.origin=$1 and r.event=$1 and not(t.destination=any($2::text[]))
        and not exists(select from sealed_receipts a where a.transfer_id=t.id)
        and not exists(select from replacement_dispatches d where d.transfer_id=t.id) limit 1`,
      request.school,
      sites,
    );
    check(!outstanding, "RECEIPT_OR_REPLACEMENT_PENDING");
  };
  if (proposing) {
    check(!pending, "REVIEW_PENDING");
    await validate();
    const proposal = uuid();
    await all(
      "insert into school_route_requests(id,school,previous,destinations,proposer,reason) values($1,$2,$3,$4,$5,$6)",
      proposal,
      b.school,
      b.previous,
      sites,
      actor,
      b.reason,
    );
    return { id: proposal, status: "PENDING" };
  }
  check(pending?.id === id, "ALREADY_REVIEWED");
  if (b.approve) {
    check(request.proposer !== actor, "INDEPENDENT_REVIEW", 403);
    await validate();
  }
  await all(
    "insert into school_route_decisions(request,reviewer,approved,reason) values($1,$2,$3,$4)",
    id,
    actor,
    b.approve,
    b.reason,
  );
  return {
    id,
    status: b.approve
      ? "APPROVED"
      : request.proposer === actor
        ? "WITHDRAWN"
        : "DECLINED",
  };
}
