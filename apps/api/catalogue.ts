import { batchPageSize, importSummaryQuery } from "../../packages/contracts/catalogue.js";
import { parse } from "csv-parse/sync";
import { check, type DB, digest } from "./core.js";

type Row = {
  skuId: string;
  title: string;
  pricePaise: string;
  publisher: string;
  publisherName?: string;
  category?: string;
  costPaise?: string;
  barcode?: string;
};
export function aliasKey(label: string) {
  const name = label
    .normalize("NFKC")
    .trim()
    .replace(/\s+/gu, " ")
    .toLowerCase();
  return /^[\d x-]+$/.test(name) && /\d/.test(name)
    ? name.replace(/[ -]/g, "")
    : name;
}
export function validISBN(code: string) {
  if (/^(978|979)\d{10}$/.test(code))
    return (
      [...code].reduce((sum, c, i) => sum + Number(c) * (i % 2 ? 3 : 1), 0) %
        10 ===
      0
    );
  return (
    /^\d{9}[\dx]$/.test(code) &&
    [...code].reduce(
      (sum, c, i) => sum + (c === "x" ? 10 : Number(c)) * (10 - i),
      0,
    ) %
      11 ===
      0
  );
}
const legacy = ["skuId", "title", "pricePaise", "publisher"];
const full = [...legacy, "publisherName", "category", "costPaise", "barcode"];
export const complete = (rows: Row[]) => rows[0]?.costPaise !== undefined;
export async function lockCatalogue(db: DB) {
  await db.all("select pg_advisory_xact_lock(87008)");
}
export function parseTitles(csv: string, admin: boolean, previous?: Row[]) {
  let rows: Row[];
  try {
    rows = parse(csv, {
      columns: (names: string[]) => {
        if (
          ![legacy, full].some(
            (cols) => JSON.stringify(cols) === JSON.stringify(names),
          )
        )
          throw Error();
        return names;
      },
      bom: true,
      trim: true,
      skip_empty_lines: true,
      max_record_size: 2048,
    });
  } catch {
    throw Object.assign(Error(), { status: 422, code: "CSV_INVALID" });
  }
  check(rows.length > 0 && rows.length <= 5000, "CHECK_ROWS", 422);
  const extended = complete(rows);
  check(!extended || admin, "ADMIN_COSTS_ONLY", 403);
  check(
    !previous || extended === complete(previous),
    "KEEP_IMPORT_FORMAT",
    422,
  );
  const text = (s: string, n: number) =>
    s.length > 0 &&
    s.length <= n &&
    s === s.trim() &&
    !/^[=+@-]/.test(s.normalize("NFKC")) &&
    !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(s);
  for (const r of rows) {
    check(
      /^[\w-]{1,60}$/.test(r.skuId) &&
        text(r.title, 200) &&
        /^[1-9]\d{0,8}$/.test(r.pricePaise) &&
        /^[\w-]{1,100}$/.test(r.publisher),
      "CHECK_ROWS",
      422,
    );
    if (extended) {
      r.publisherName = r
        .publisherName!.normalize("NFKC")
        .trim()
        .replace(/\s+/gu, " ");
      check(
        text(r.publisherName, 160) &&
          r.publisherName.length >= 2 &&
          /\p{L}/u.test(r.publisherName),
        "CHECK_PUBLISHER_NAME",
        422,
      );
      check(
        ["books", "notebooks", "stationery"].includes(r.category!),
        "CHECK_CATEGORY",
        422,
      );
      check(/^[1-9]\d{0,8}$/.test(r.costPaise!), "CHECK_UNIT_COST", 422);
      check(/^[a-zA-Z0-9][\w.-]{1,99}$/.test(r.barcode!), "CHECK_BARCODE", 422);
      if (/^(978|979)\d{10}$/.test(r.barcode!))
        check(validISBN(r.barcode!), "INVALID_ISBN", 422);
    }
  }
  check(
    new Set(rows.map((r) => r.skuId.toUpperCase())).size === rows.length,
    "CHECK_ROWS",
    422,
  );
  return rows;
}

// Compare proposed scans with the entire catalogue and active local aliases.
// Publishing takes the same lock as alias creation and repeats these checks.
export async function assess(db: DB, rows: Row[], version: number) {
  const extended = complete(rows);
  const codes = new Map<string, string>();
  const names = new Map<string, string>();
  const publisherNames = new Map<string, string>();
  const claims = new Map<string, string>();
  const aliasClaims = new Map<string, string>();
  const issues: { skuId: string; reason: string }[] = [];
  const completed: string[] = [];
  const suppliers = await db.all(
    `select p.id,n.name from publishers p left join publisher_profiles n on n.publisher=p.id order by p.id`,
  );
  for (const s of suppliers) {
    codes.set(s.id.toUpperCase(), s.id);
    if (s.name) {
      names.set(s.id, s.name);
      publisherNames.set(s.name.toLowerCase(), s.id);
    }
  }
  const publishers = new Map<
    string,
    { code: string; name: string; action: "CREATE" | "NAME" | "EXISTING" }
  >();
  for (const row of rows) {
    const { skuId, publisher } = row;
    const issue = (reason: string) => issues.push({ skuId, reason });
    const mapped = codes.get(publisher.toUpperCase());
    if (mapped && mapped !== publisher)
      issue("Use the exact publisher code " + mapped);
    if (!extended && !mapped) issue("Unknown publisher " + publisher);
    const name = row.publisherName ?? names.get(publisher) ?? "";
    const owner = publisherNames.get(name.toLowerCase());
    if (extended && owner && owner !== publisher)
      issue("Publisher name already assigned to " + owner);
    if (extended && names.has(publisher) && names.get(publisher) !== name)
      issue("Check the registered name for " + publisher);
    const prior = publishers.get(publisher);
    if (prior && prior.name !== name)
      issue("One name is required for " + publisher);
    if (!prior)
      publishers.set(publisher, {
        code: publisher,
        name,
        action: !mapped
          ? "CREATE"
          : extended && !names.has(publisher)
            ? "NAME"
            : "EXISTING",
      });
    codes.set(publisher.toUpperCase(), publisher);
    if (name) publisherNames.set(name.toLowerCase(), publisher);
    for (const code of [skuId, ...(row.barcode ? [row.barcode] : [])]) {
      const key = code.toUpperCase();
      if (claims.has(key) && claims.get(key) !== skuId)
        issue("Scan also identifies " + claims.get(key));
      claims.set(key, skuId);
      const alias = aliasKey(code);
      if (aliasClaims.has(alias) && aliasClaims.get(alias) !== skuId)
        issue("Scan duplicates another label");
      aliasClaims.set(alias, skuId);
    }
  }
  const keys = [...claims.keys()];
  const products = await db.all(
    `select p.sku,p.title,p.category,p.price,p.cost,p.publisher,p.barcode,
    exists(select from moves m where m.sku=p.sku) or exists(select from stock s where s.sku=p.sku)
      or exists(select from procurement q where q.sku=p.sku) used
    from products p where upper(p.sku)=any($1) or upper(p.barcode)=any($1) order by p.sku`,
    keys,
  );
  const byId = new Map(rows.map((r) => [r.skuId, r]));
  for (const p of products) {
    const skuId = claims.get(p.sku.toUpperCase());
    const barcode = p.barcode ? claims.get(p.barcode.toUpperCase()) : null;
    if (barcode && barcode !== skuId)
      issues.push({
        skuId: barcode,
        reason: "Barcode already belongs to " + p.sku,
      });
    if (!skuId) continue;
    const row = byId.get(skuId)!;
    if (
      extended &&
      p.sku === skuId &&
      p.cost === null &&
      !p.barcode &&
      !p.used &&
      p.title === row.title &&
      p.publisher === row.publisher &&
      p.price === row.pricePaise &&
      p.category === row.category
    ) {
      completed.push(skuId);
    } else
      issues.push({
        skuId,
        reason: "Already in the catalogue or conflicts with " + p.sku,
      });
  }
  const aliases = await db.all(
    "select distinct lookup,sku from catalogue_aliases where retired_by is null and lookup=any($1) order by lookup,sku",
    [...aliasClaims.keys()],
  );
  for (const a of aliases) {
    const skuId = aliasClaims.get(a.lookup)!;
    if (a.sku !== skuId)
      issues.push({
        skuId,
        reason: "A local search name or ISBN belongs to " + a.sku,
      });
  }
  const directory = [...publishers.values()];
  return {
    version,
    extended,
    additions: rows.length - completed.length,
    completions: completed.length,
    publishers: directory,
    issues: issues.slice(0, 50),
    issueCount: issues.length,
    reviewKey: digest(
      JSON.stringify([version, rows, directory, completed, issues]),
    ),
    completed,
  };
}

export async function publishTitles(
  db: DB,
  rows: Row[],
  id: string,
  version: number,
  actor: string,
  key?: string,
) {
  await lockCatalogue(db);
  const plan = await assess(db, rows, version);
  if (!plan.extended)
    check(
      !plan.publishers.some((x) => x.action === "CREATE"),
      "UNKNOWN_PUBLISHER",
      422,
    );
  check(!plan.issueCount, "CATALOGUE_CONFLICT");
  if (plan.extended) check(plan.reviewKey === key, "RECHECK_IMPORT", 412);
  const suppliers = JSON.stringify(
    plan.publishers.filter((p) => p.action !== "EXISTING"),
  );
  await db.all(
    `insert into publishers(id)
    select code from jsonb_to_recordset($1) x(code text,action text) where action='CREATE'`,
    suppliers,
  );
  await db.all(
    `insert into publisher_profiles(publisher,name,batch,version,reviewer)
    select code,name,$2,$3,$4 from jsonb_to_recordset($1) x(code text,name text)`,
    suppliers,
    id,
    version,
    actor,
  );
  const items = JSON.stringify(rows);
  await db.all(
    `insert into products(sku,title,price,publisher,category,cost,barcode)
    select "skuId",title,"pricePaise"::bigint,publisher,coalesce(category,'books'),"costPaise"::bigint,barcode
    from jsonb_to_recordset($1) as t("skuId" text,title text,"pricePaise" text,publisher text,category text,"costPaise" text,barcode text)
    where not ("skuId"=any($2::text[]))`,
    items,
    plan.completed,
  );
  if (!plan.extended) return;
  if (plan.completions) {
    const updated = await db.all(
      `update products p set cost=t."costPaise"::bigint,barcode=t.barcode
      from jsonb_to_recordset($1) t("skuId" text,"costPaise" text,barcode text)
      where p.sku=t."skuId" and p.sku=any($2::text[]) and p.cost is null and p.barcode is null returning p.sku`,
      items,
      plan.completed,
    );
    check(updated.length === plan.completions, "RECHECK_IMPORT", 412);
  }
  await db.all(
    `insert into catalogue_entries(sku,batch,version,completed,reviewer)
    select sku,$2,$3,sku=any($4::text[]),$5 from unnest($1::text[]) sku`,
    rows.map((r) => r.skuId),
    id,
    version,
    plan.completed,
    actor,
  );
}

// The selector only needs metadata. Avoid transferring every unposted
// revision's titles, barcodes and purchase costs to a staff browser.
export async function batchSummaries(
  db: DB,
  uid: string,
  admin: boolean,
  query: unknown,
) {
  const { after } = importSummaryQuery.parse(query);
  const rows = await db.all(
    `select i.id, i.uid, r.version, jsonb_array_length(r.items) "titleCount"
       from imports i
       cross join lateral (
         select version, items from import_revisions
          where batch=i.id order by version desc limit 1
       ) r
      where i.posted is null and (i.uid=$1 or $2)
        and ($3::uuid is null or i.id > $3)
      order by i.id limit $4`,
    uid, admin, after ?? null, batchPageSize + 1,
  );
  const items = rows.slice(0, batchPageSize);
  return {
    items,
    nextCursor: rows.length > batchPageSize ? items.at(-1).id : null,
  };
}
