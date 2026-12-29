import { check, uuid, type DB } from "./core.js";
export async function tradeSchoolData(db: DB) {
  return {
    accounts: await db.all("select * from school_accounts order by id"),
    invoices:
      await db.all(`select s.*,s.invoice::float8 "invoicePaise",s.cost::float8 "costPaise",e.outstanding::float8 "outstandingPaise",e.custody::float8 "custodyPaise",e.remitted::float8 "remittedPaise",e.offset_amount::float8 "offsetPaise",(e.remitted+e.custody+e.offset_amount)::float8 "collectedPaise"
 from school_invoices s join exposure e on e.id=s.id order by s.at desc,s.id`),
    history:
      await db.all(`select t.*,t.event_version "eventVersion",
 (select l.academic_year from school_links l join school_link_reviews d on d.request=l.id
  where d.approved and l.event=t.event and l.revision=t.event_version-1 and l.code=t.code) "eventYear",
 r.reviewer,r.reason decision,r.reviewed,1+(r.request is not null)::int version,
 case when r.request is null then 'PENDING' when not r.approved then 'DECLINED' when a.id is not null then 'ACTIVE' else 'SUPERSEDED' end state
 from trade_links t left join trade_link_reviews r on r.request=t.id left join active_trade_links a on a.id=t.id order by t.created desc`),
  };
}
export async function tradeLinks(
  db: DB,
  op: string,
  uid: string,
  b: any,
  id: string,
  v: number,
) {
  const { one, all } = db;
  if (op === "tradeSchools") return tradeSchoolData(db);
  await one("select pg_advisory_xact_lock(55001,1)");
  const propose = op === "proposeTradeLink";
  const t = propose
    ? {
        debtor: b.debtor,
        invoice: b.invoice,
        event: b.event,
        code: b.schoolCode?.toUpperCase(),
        revision: b.revision,
        account_version: b.accountVersion,
        event_version: b.eventVersion,
      }
    : await one(
        "select * from trade_links where id::text=lower($1) and not exists(select from trade_link_reviews where request=trade_links.id)",
        id,
      );
  if (!propose) {
    check(t && v === 1, "STALE_VERSION", 412);
    id = t.id;
    check(t.maker !== uid, "INDEPENDENT_REVIEW", 403);
  }
  if (propose || b.approve) {
    const account = await one(
      "select * from school_accounts where id=$1",
      t.debtor,
    );
    check(account, "SCHOOL_ACCOUNT_REQUIRED", 422);
    check(account.version === t.account_version, "STALE_VERSION", 412);
    if (propose) check(!!b.unlink === !t.code, "INVALID_TRADE_LINK", 422);
    if (t.invoice) {
      const sale = await one(
        "select * from school_invoices where id=$1 and debtor=$2",
        t.invoice,
        t.debtor,
      );
      check(sale, "CONFIRMED_INVOICE_REQUIRED", 422);
      check(sale.version === t.revision, "STALE_VERSION", 412);
      if (t.code) {
        check(
          t.code === account.code && t.event && t.event_version,
          "ACCOUNT_SCHOOL_MISMATCH",
          422,
        );
        check(
          await one(
            "select from school_directory where event=$1 and code=$2 and version=$3",
            t.event,
            t.code,
            t.event_version,
          ),
          "STALE_SCHOOL_LINK",
          412,
        );
      } else
        check(
          !t.event && !t.event_version && sale.event,
          "INVALID_TRADE_LINK",
          422,
        );
      check(sale.event !== t.event, "UNCHANGED_LINK", 422);
    } else {
      check(t.revision === account.version, "STALE_VERSION", 412);
      check(
        !t.event && !t.event_version && (t.code ?? null) !== account.code,
        "INVALID_TRADE_LINK",
        422,
      );
      if (t.code)
        check(
          await one("select from school_directory where code=$1", t.code),
          "UNKNOWN_SCHOOL",
          422,
        );
      check(
        !(await one(
          "select from school_invoices where debtor=$1 and event is not null",
          t.debtor,
        )),
        "UNLINK_INVOICES_FIRST",
      );
    }
  }
  if (propose)
    return one(
      "insert into trade_links(id,reference,debtor,invoice,event,code,revision,account_version,event_version,reason,maker) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id,1 version",
      uuid(),
      b.reference.toUpperCase(),
      t.debtor,
      t.invoice,
      t.event,
      t.code,
      t.revision,
      t.account_version,
      t.event_version,
      b.reason,
      uid,
    );
  await all(
    "insert into trade_link_reviews(request,reviewer,approved,reason) values($1,$2,$3,$4)",
    id,
    uid,
    b.approve,
    b.reason,
  );
  return { id, version: 2 };
}
