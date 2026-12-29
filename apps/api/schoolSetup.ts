import { check, type DB, uuid } from "./core.js";

export const setupOps = new Set([
  "schoolSetup",
  "proposeSchool",
  "decideSchool",
]);

// A location code also identifies inventory and staff access. Serialise the
// relatively infrequent changes to this namespace, including invitations.
export async function lockSchoolCodes(db: DB) {
  await db.all("select pg_advisory_xact_lock(87007)");
}

export async function schoolSetup(
  db: DB,
  op: string,
  actor: string,
  body: any,
  id: string,
) {
  const { one, all } = db;
  if (op === "schoolSetup") {
    return {
      schools: await all("select * from school_readiness order by id"),
      requests:
        await all(`select p.id,p.code,p.name,p.commission_bps "commissionBps",
        p.expense::float8 "expensePaise",p.proposer,p.reason,p.created,
        d.reviewer,d.approved,d.reason "reviewNote",d.decided
        from school_proposals p left join school_decisions d on d.request=p.id
        order by (d.request is null) desc,p.created desc,p.id`),
    };
  }

  await lockSchoolCodes(db);
  const validate = async (
    code: string,
    name: string,
    except: string | null,
  ) => {
    check(
      !["GUEST", "WAREHOUSE", "SHOP"].includes(code),
      "RESERVED_LOCATION",
      422,
    );
    check(
      !(await one(
        `select 1 from events where upper(id)=$1 or lower(trim(name))=lower($2)
      union all select 1 from school_proposals p where p.id is distinct from $3::uuid
        and (p.code=$1 or lower(p.name)=lower($2))
        and not exists(select from school_decisions d where d.request=p.id)`,
        code,
        name,
        except,
      )),
      "DUPLICATE_SCHOOL",
    );
    check(
      !(await one(
        `select 1 from users where role<>'GUEST' and upper(loc)=$1
      union all select 1 from staff_invites where upper(loc)=$1 and status<>'REVOKED'
      union all select 1 from stock where upper(loc)=$1`,
        code,
      )),
      "LOCATION_IN_USE",
    );
  };
  if (op === "proposeSchool") {
    const name = body.name.normalize("NFKC").replace(/\s+/gu, " ").trim();
    check(
      name.length >= 2 &&
        name.length <= 140 &&
        /\p{L}/u.test(name) &&
        !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(name),
      "INVALID_SCHOOL_NAME",
      422,
    );
    await validate(body.code, name, null);
    const request = uuid();
    await all(
      `insert into school_proposals(id,code,name,commission_bps,expense,proposer,reason)
      values($1,$2,$3,$4,$5,$6,$7)`,
      request,
      body.code,
      name,
      body.commissionBps,
      body.expensePaise,
      actor,
      body.reason,
    );
    return { id: request, status: "PENDING" };
  }

  const p = await one("select * from school_proposals where id=$1", id);
  check(p, "NOT_FOUND", 404);
  id = p.id;
  check(
    !(await one("select 1 from school_decisions where request=$1", id)),
    "ALREADY_REVIEWED",
  );
  if (body.approve) {
    check(p.proposer !== actor, "INDEPENDENT_REVIEW", 403);
    await validate(p.code, p.name, id);
    await all(
      `insert into events(id,name,active,commission_bps,expense)
      values($1,$2,false,$3,$4)`,
      p.code,
      p.name,
      p.commission_bps,
      p.expense,
    );
  }
  await all(
    "insert into school_decisions(request,reviewer,approved,reason) values($1,$2,$3,$4)",
    id,
    actor,
    body.approve,
    body.reason,
  );
  if(body.approve) await all("select register_school_terms($1)",id);
  return {
    id,
    status: body.approve
      ? "APPROVED"
      : p.proposer === actor
        ? "WITHDRAWN"
        : "DECLINED",
  };
}
