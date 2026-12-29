import { type DB, check, uuid } from "./core.js";
export const sealOps = new Set([
  "sealCounts",
  "beginSeals",
  "countSeals",
  "abandonSeals",
]);

function present(c: any) {
  const {
    id,
    loc,
    reference,
    counter,
    created,
    reviewer,
    state,
    version,
    reason,
  } = c;
  const row = {
    id,
    loc,
    reference,
    counter,
    created,
    reviewer,
    state,
    version,
    reason: state === "RECOUNT" ? null : reason,
  };
  // Neither observer receives the expected list or the other observation before review.
  if (!["MATCHED", "INVESTIGATE"].includes(state)) return row;
  const expected = new Set<string>(c.expected);
  function comparison(values: string[], issues: string[] | null) {
    const found = new Set(values);
    return {
      count: found.size,
      missing: [...expected].filter((x) => !found.has(x)),
      unexpected: values.filter((x) => !expected.has(x)),
      serialIssues: issues,
    };
  }
  return {
    ...row,
    expected: expected.size,
    serialsOnFile: c.witnesses?.length ?? null,
    first: comparison(c.initial, c.initial_issues),
    second: comparison(c.verification, c.verification_issues),
  };
}

export async function sealCounts(
  db: DB,
  op: string,
  a: any,
  b: any,
  id: string,
  v: number,
) {
  const { one, all } = db,
    admin = a.role === "ADMIN";
  if (op === "sealCounts")
    return {
      items: (
        await all(
          `select * from (
      select *,row_number() over (partition by loc order by created desc,id) latest,
        row_number() over (partition by (state in ('OPEN','RECOUNT')) order by created desc,id) recency
      from seal_status where $1 or loc=$2
    ) scoped where state in ('OPEN','RECOUNT') or recency<=100 or (latest=1 and state<>'MATCHED')
    order by (state in ('OPEN','RECOUNT')) desc,created desc,id`,
          admin,
          a.loc,
        )
      ).map(present),
    };
  async function snapshot(loc: string) {
    // A reseal can change the evidence even if stock never moved.
    const current = await one(
      `with here as (
      select b.id,w.sample,w.attempt,w.seal
      from bags b left join lateral (
        select k.sample,k.attempt,k.seal from bag_samples s join sample_checks k on k.sample=s.id
        where s.selected=b.id and k.passed order by k.recorded desc,k.sample desc limit 1
      ) w on true where b.loc=$1 and b.consumed is null
    ) select array(select id from here order by id) expected,
      coalesce((select jsonb_agg(jsonb_build_object('bag',id,'sample',sample,'attempt',attempt) order by id)
        from here where sample is not null),'[]') witnesses,
      coalesce((select jsonb_object_agg(id,seal) from here where sample is not null),'{}') serials,
      (select coalesce(max(id),0) from moves where starts_with(loc,$1||'#') and loc<>$1||'#inspection') cutoff`,
      loc,
    );
    return current;
  }
  if (op === "beginSeals") {
    await one(
      "select pg_advisory_xact_lock(hashtext('seal-count:'||$1))",
      a.loc,
    );
    check(
      !(await one(
        "select from seal_status where loc=$1 and state in ('OPEN','RECOUNT')",
        a.loc,
      )),
      "COUNT_IN_PROGRESS",
    );
    const s = await snapshot(a.loc);
    check(s.expected.length <= 10000, "COUNT_LIMIT", 422);
    id = uuid();
    await all(
      "insert into seal_counts(id,loc,reference,counter,expected,cutoff,witnesses) values($1,$2,$3,$4,$5,$6,$7)",
      id,
      a.loc,
      b.reference.toUpperCase(),
      a.uid,
      s.expected,
      s.cutoff,
      JSON.stringify(s.witnesses),
    );
  } else {
    check(
      await one(
        "select id from seal_counts where id=$1 and ($2 or loc=$3) for update",
        id,
        admin,
        a.loc,
      ),
      "FORBIDDEN",
      403,
    );
    const c = await one("select * from seal_status where id=$1", id);
    check(
      c.version === v && ["OPEN", "RECOUNT"].includes(c.state),
      "STALE_VERSION",
      412,
    );
    let outcome = "ABANDONED";
    let issues: string[] | null = null;
    if (op === "countSeals") {
      if (v === 1)
        check(a.uid === c.counter && a.loc === c.loc, "COUNT_OWNER", 403);
      else check(a.uid !== c.counter, "INDEPENDENT_REVIEW", 403);
      const ids = new Set<string>(b.scanned);
      check(ids.size === b.scanned.length, "DUPLICATE_SEAL", 422);
      check(
        !b.serials || b.serials.length === b.scanned.length,
        "PAIR_EACH_SERIAL",
        422,
      );
      const s = await snapshot(c.loc);
      const same = (list: string[]) =>
        list.length === ids.size && list.every((x) => ids.has(x));
      if (
        c.cutoff !== s.cutoff ||
        JSON.stringify(c.expected) !== JSON.stringify(s.expected) ||
        JSON.stringify(c.witnesses) !== JSON.stringify(s.witnesses)
      )
        outcome = "STALE";
      else {
        issues = b.scanned.filter((bag: string, index: number) => {
          const serial = b.serials?.[index]?.toUpperCase();
          const expected = Object.hasOwn(s.serials, bag)
            ? s.serials[bag]
            : undefined;
          return serial !== expected || serial === bag.toUpperCase();
        });
        if (v === 1) outcome = "RECOUNT";
        else
          outcome =
            same(c.expected) &&
            same(c.initial) &&
            c.initial_issues?.length === 0 &&
            issues?.length === 0
              ? "MATCHED"
              : "INVESTIGATE";
      }
    }
    await all(
      "insert into seal_readings(count_id,pass,actor,scanned,outcome,reason,serial_issues) values($1,$2,$3,$4,$5,$6,$7)",
      id,
      v,
      a.uid,
      b.scanned ?? [],
      outcome,
      b.reason,
      issues,
    );
  }
  return present(await one("select * from seal_status where id=$1", id));
}
