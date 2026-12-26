import { type DB, check, uuid } from "./core.js";
import { purchasing } from "./purchasing.js";
import { stockDesk } from "./stock.js";
import { dockIssues, handleDockIssue } from "./dockIssues.js";
import {
  allocate,
  draftLimit,
  eligibleCopies,
  type Bin,
  type Stack,
  type Supply,
} from "../../packages/sorting.js";

export const dockOps = new Set([
  "dockDesk",
  "proposeDockIssue",
  "reviewDockIssue",
  "draftShortagePurchase",
  "addBin",
  "addLoad",
  "checkCarton",
  "routeStock",
  "shelfStock",
  "releaseBin",
  "sendBin",
]);
const variant = (d: any) =>
  [
    d.academicYear,
    "Class " + d.classLabel,
    d.section,
    d.language2,
    d.language3,
    d.kind,
    "v" + (d.recipeVersion || 1),
  ]
    .filter(Boolean)
    .join(" · ");
const day = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);

async function state({ all }: DB, loc: string) {
  const rows = await all(
    `select b.id,b.label,b.sets,b.due::text,r.id recipe,r.detail,r.event,e.name,
      p.id is not null and e.active active from sort_bins b join recipes r on r.id=b.recipe
      join events e on e.id=r.event left join published_recipes p on p.id=r.id
      where b.loc=$1 order by b.due,b.label`,
    loc,
  );
  const ledger = await all(
    `select bin,sku,count(*)::int entries,
      sum(case when action in ('PLACE','PICK') then quantity else -quantity end)::int placed,
      sum(case when action='SEND' then quantity else 0 end)::int sent
      from sort_log where loc=$1 and bin is not null group by bin,sku`,
    loc,
  );
  const records = new Map(ledger.map((x) => [x.bin + ":" + x.sku, x]));
  const bins: (Bin & { version: number; event: string })[] = rows.map((r) => {
    let version = 1;
    const items = r.detail.items.map((item: any) => {
      const x = records.get(r.id + ":" + item.skuId);
      version += x?.entries ?? 0;
      return {
        skuId: item.skuId,
        title: item.title,
        edition: item.edition ?? "",
        quantity: item.quantity,
        placed: x?.placed ?? 0,
        sent: x?.sent ?? 0,
      };
    });
    return {
      id: r.id,
      label: r.label,
      sets: r.sets,
      due: r.due,
      school: r.name,
      recipeId: r.recipe,
      event: r.event,
      active: r.active,
      variant: variant(r.detail),
      version,
      items,
    };
  });
  const stacks: (Stack & { version: number })[] = await all(
    `select carton,sku "skuId",count(*)::int as version,
    sum(case when action='STAGE' then quantity else -quantity end)::int units
    from sort_log where loc=$1 and carton is not null group by carton,sku
    having sum(case when action='STAGE' then quantity else -quantity end)>0 order by min(created),carton,sku`,
    loc,
  );
  const skus = [...new Set(bins.flatMap((b) => b.items.map((x) => x.skuId)))];
  const supply: Supply[] = await all(
    `select p.sku "skuId",coalesce(p.publisher,'') publisher,coalesce(s.units-s.held,0) free,
    coalesce((select sum(q.quantity)::bigint from procurement q
      where q.sku=p.sku and q.destination=$1 and q.approver is null and q.expected_at>now()),0)::float8 pending,
    coalesce((select json_agg(json_build_object('quantity',i.remaining,'eta',
      (i.expected_at at time zone 'Asia/Kolkata')::date::text)) from incoming_lines i
      where i.sku=p.sku and i.destination=$1),'[]'::json) incoming
    from products p left join stock s on p.sku=s.sku and s.loc=$1 where p.sku=any($2) order by p.sku`,
    loc,
    skus,
  );
  return { location: loc, today: day(), bins, stacks, supply };
}
async function desk(db: DB, loc: string, admin: boolean) {
  const { all } = db;
  const data = await state(db, loc);
  const recipes = admin
    ? (
        await all(`select r.id,r.detail,e.name from published_recipes r join events e on e.id=r.event
    where e.active order by e.name,r.id`)
      ).map((r) => ({ id: r.id, school: r.name, variant: variant(r.detail) }))
    : [];
  const orders = await all(
    `select h.id,h.reference,h.publisher,h.version,
    json_agg(json_build_object('skuId',p.sku,'title',k.title,'barcode',k.barcode,'remaining',p.quantity-p.received)
      order by p.sku) lines from procurement h join procurement p on coalesce(p.parent_id,p.id)=h.id
    join products k on k.sku=p.sku where h.parent_id is null and h.approver is not null and h.destination=$1
    and (h.matched_at is null or exists(select 1 from dock_loads d join dock_cartons c on c.load_id=d.id
      left join dock_checks x on x.carton=c.id where d.purchase_id=h.id and x.carton is null))
    group by h.id order by h.created desc`,
    loc,
  );
  const cartons = await all(
    `select c.id,c.ordinal,d.id "loadId",d.carrier,d.lr,d.mode,d.eta,d.cartons,
      h.id "purchaseId",h.reference,x.checked_at checked,x.reference receipt,
      coalesce(x.lines,'[]') lines,coalesce(x.exceptions,'[]') exceptions
    from dock_cartons c join dock_loads d on d.id=c.load_id join procurement h on h.id=d.purchase_id
    left join dock_checks x on x.carton=c.id where h.destination=$1 order by d.eta,d.id,c.ordinal`,
    loc,
  );
  return {
    ...data,
    recipes,
    orders,
    cartons,
    issues: await dockIssues(db, loc),
  };
}
export async function dock(
  db: DB,
  op: string,
  a: any,
  b: any,
  id: string,
  v: number,
) {
  const { one, all, move } = db,
    admin = a.role === "ADMIN",
    loc = a.loc;
  if (op === "proposeDockIssue" || op === "reviewDockIssue")
    return handleDockIssue(db, op, a, b, id, v);
  if (op === "dockDesk" || op === "addBin" || op === "draftShortagePurchase") {
    check(
      (admin || loc === id) &&
        (await one(
          "select 1 from users where active and loc=$1 and role='WAREHOUSE'",
          id,
        )),
      "FORBIDDEN",
      403,
    );
    if (op === "dockDesk") return desk(db, id, admin);
    check(admin, "FORBIDDEN", 403);
    await all("select pg_advisory_xact_lock(hashtextextended($1,1))", id);
    if (op === "draftShortagePurchase") {
      // Serialise with routing, recipe replacement, receipts and other drafts.
      await all(
        "select e.id from events e join recipes r on r.event=e.id join sort_bins b on b.recipe=r.id where b.loc=$1 order by e.id for share of e",
        id,
      );
      await all(
        "select sku from stock where loc=$1 and sku=any($2) order by sku for update",
        id,
        b.lines.map((l: { skuId: string }) => l.skuId),
      );
      const data = await state(db, id);
      const { needs, coverage } = allocate(
        data.bins,
        data.stacks,
        data.supply,
        data.today,
      );
      const arrival = new Date(Date.parse(b.expectedAt) + 19800000)
        .toISOString()
        .slice(0, 10);
      for (const line of b.lines) {
        const need = needs.find((n) => n.skuId === line.skuId);
        check(
          need &&
            need.publisher === b.publisher &&
            line.quantity <= draftLimit(need),
          "SHORTAGE_CHANGED",
          412,
        );
        check(
          line.quantity <= eligibleCopies(coverage, line.skuId, arrival),
          "ARRIVAL_AFTER_PACK_DATE",
          422,
        );
      }
      return purchasing(db, "purchase", a, { ...b, destination: id }, "", 0);
    }
    const r = await one(
      "select e.id from recipes r join events e on r.event=e.id where r.id=$1 and e.active for share of e",
      b.recipeId,
    );
    check(
      r &&
        (await one("select 1 from published_recipes where id=$1", b.recipeId)),
      "RECIPE_REPLACED",
      412,
    );
    return one(
      "insert into sort_bins(id,loc,label,recipe,sets,due,actor) values($1,$2,$3,$4,$5,$6,$7) returning id",
      uuid(),
      id,
      b.label.toUpperCase(),
      b.recipeId,
      b.sets,
      b.due,
      a.uid,
    );
  }
  if (op === "addLoad") {
    const h = await one(
      "select * from procurement where id=$1 and parent_id is null and approver is not null for update",
      id,
    );
    check(h && (admin || h.destination === loc), "FORBIDDEN", 403);
    check(h.version === v, "STALE_VERSION", 412);
    check(
      await one(
        "select 1 from procurement where (id=$1 or parent_id=$1) and received<quantity",
        id,
      ),
      "ORDER_COMPLETE",
    );
    const load = uuid();
    await all(
      "insert into dock_loads(id,purchase_id,carrier,lr,mode,eta,cartons,actor) values($1,$2,$3,$4,$5,$6,$7,$8)",
      load,
      id,
      b.carrier,
      b.lr,
      b.mode,
      b.eta,
      b.cartons,
      a.uid,
    );
    await all(
      "insert into dock_cartons(id,load_id,ordinal) select gen_random_uuid(),$1,i from generate_series(1,$2::int)i",
      load,
      b.cartons,
    );
    return { id: load };
  }
  check(a.role === "WAREHOUSE", "FORBIDDEN", 403);
  // Serialize physical put-away against the newest bin and carton totals at this site.
  await all("select pg_advisory_xact_lock(hashtextextended($1,1))", loc);
  async function log(
    action: string,
    sku: string,
    n: number,
    carton: string | null,
    bin: string | null,
    reason: string,
  ) {
    const ref = uuid();
    await all(
      "insert into sort_log(id,loc,sku,actor,carton,bin,quantity,action,reason) values($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      ref,
      loc,
      sku,
      a.uid,
      carton,
      bin,
      n,
      action,
      reason,
    );
    return "SORT:" + ref;
  }
  if (op === "checkCarton") {
    const p = await one(
      `select h.id,h.version from dock_cartons c join dock_loads d on c.load_id=d.id
      join procurement h on h.id=d.purchase_id where c.id=$1 and h.destination=$2 for update of h,c`,
      id,
      loc,
    );
    check(p, "FORBIDDEN", 403);
    check(
      !(await one("select 1 from dock_checks where carton=$1", id)),
      "CARTON_ALREADY_CHECKED",
    );
    check(p.version === v, "STALE_VERSION", 412);
    check(b.lines.length || b.exceptions.length, "EMPTY_CARTON", 422);
    const reference = "CT-" + id.toUpperCase();
    // Same transaction, PO lock, variance, invoice matching and automatic prepaid allocation as normal receiving.
    if (b.lines.length)
      await purchasing(
        db,
        "acceptGoods",
        a,
        { lines: b.lines, reference, cartonId: id },
        p.id,
        v,
      );
    const lines = [];
    for (const line of b.lines) {
      const row = await one(
        "select units-held free from stock where loc=$1 and sku=$2 for update",
        loc,
        line.skuId,
      );
      const staged = Math.min(row.free, line.quantity);
      lines.push({ ...line, staged });
    }
    await all(
      "insert into dock_checks(carton,reference,actor,lines,exceptions) values($1,$2,$3,$4,$5)",
      id,
      reference,
      a.uid,
      JSON.stringify(lines),
      JSON.stringify(b.exceptions),
    );
    for (const x of lines)
      if (x.staged)
        await move(
          loc,
          x.skuId,
          0,
          x.staged,
          await log("STAGE", x.skuId, x.staged, id, null, reference),
        );
    return { id, reference };
  }
  // Block booklist replacement during routing. Obsolete lanes can only be released.
  if (op !== "shelfStock")
    await all(
      "select e.id from events e join recipes r on r.event=e.id join sort_bins b on b.recipe=r.id where b.loc=$1 order by e.id for share of e",
      loc,
    );
  const s = await state(db, loc);
  const { routes, surplus } = allocate(s.bins, s.stacks, s.supply, s.today);
  const sku = b.skuId,
    n = b.quantity;
  if (op === "shelfStock") {
    const stack = s.stacks.find((x) => x.carton === id && x.skuId === sku);
    check(stack && stack.version === v, "STALE_VERSION", 412);
    check(
      surplus.some((x) => x.carton === id && x.skuId === sku && x.units >= n),
      "CHECK_DESTINATIONS",
    );
    await move(loc, sku, 0, -n, await log("SHELF", sku, n, id, null, b.reason));
    return { id };
  }
  const bin = s.bins.find((x) => x.id === id);
  if (!bin)
    throw Object.assign(Error("FORBIDDEN"), { code: "FORBIDDEN", status: 403 });
  check(bin.version === v, "STALE_VERSION", 412);
  check(bin.label === b.label.toUpperCase(), "WRONG_BIN", 422);
  check(bin.active || op === "releaseBin", "RECIPE_REPLACED", 412);
  if (op === "routeStock") {
    check(
      routes.some(
        (r) =>
          r.bin === id &&
          r.skuId === sku &&
          r.carton === (b.carton ?? "") &&
          r.units >= n,
      ),
      "CHECK_DESTINATIONS",
    );
    const source = await log(
      b.carton ? "PLACE" : "PICK",
      sku,
      n,
      b.carton,
      id,
      bin.recipeId,
    );
    // A staged copy is already held. Moving it between bins cannot add another hold.
    if (!b.carton) await move(loc, sku, 0, n, source);
  } else {
    check(
      bin.items.some((x) => x.skuId === sku && x.placed >= n),
      "CHECK_BIN_BALANCE",
    );
    if (op === "releaseBin")
      await move(
        loc,
        sku,
        0,
        -n,
        await log("RELEASE", sku, n, null, id, b.reason),
      );
    else {
      check(op === "sendBin", "UNKNOWN_OPERATION", 422);
      const t = await stockDesk(
        db,
        "dispatch",
        a,
        { ...b, destination: bin.event },
        "",
        0,
        true,
      );
      await log("SEND", sku, n, null, id, t.id);
      return { id: t.id };
    }
  }
  return { id };
}
