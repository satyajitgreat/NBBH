import { z } from "zod";
import { check, type DB } from "./core.js";
import { simulateQuotation } from "./quotation.js";
import {
  offer,
  offerQuery,
  savedOffer,
  type SaveSchoolOffer,
} from "../../packages/contracts/schoolCopy.js";

const fields = `id, 'NBBH-Q-' || to_char(issued at time zone 'Asia/Kolkata','YYYY') || '-' ||
  lpad(serial::text,greatest(4,length(serial::text)),'0') as reference, issued, offer`;

export async function saveSchoolCopy(
  db: DB,
  author: string,
  body: SaveSchoolOffer,
) {
  const q = body.terms,
    src = q.source,
    expected = body.expected;
  const r = await simulateQuotation(db, q);
  check(
    expected.previewDigest === r.previewDigest &&
      expected.salesPaise === r.salesPaise &&
      expected.eligiblePaise === r.eligiblePaise &&
      expected.commissionPaise === r.proposed.commissionPaise &&
      expected.netPaise === r.proposed.netPaise &&
      expected.grossPaise === r.grossPaise &&
      expected.prices.length === r.lines.length &&
      r.lines.every((l, i) => l.pricePaise === expected.prices[i]),
    "QUOTE_CHANGED",
    409,
  );
  const lists = await db.all(
    `select r.id, e.name, r.detail->>'academicYear' school_year,
    r.shop_index->>'grade' grade,r.detail->>'section' section,
    r.detail->>'language2' as second_language,r.detail->>'language3' as third_language,r.detail->>'kind' kind,
    exists(select from jsonb_array_elements(r.detail->'items') i where (i->>'optional')::boolean) extras
    from published_recipes r join family_events e on e.id=r.event
    where r.event=$1 and e.active and r.id=any($2::text[])`,
    src.school,
    r.lines.map((l) => l.recipeId),
  );
  const lookup = new Map(lists.map((row) => [row.id, row]));
  check(lists.length === r.lines.length, "QUOTE_CHANGED", 409);
  // Only school-facing fields cross this boundary. Never serialize the forecast or user input here.
  const selected = offer.parse({
    school: lists[0].name,
    year: lists[0].school_year,
    lines: r.lines.map((line, i) => {
      const l = lookup.get(line.recipeId)!;
      const label = [
        "Class " + l.grade,
        l.section,
        l.second_language,
        l.third_language,
        l.kind,
        l.extras
          ? src.lines[i].includeOptional
            ? "With optional items"
            : "Required items only"
          : null,
      ]
        .filter(Boolean)
        .join(" · ");
      return { label, sets: line.sets, pricePaise: line.pricePaise };
    }),
    sets: r.sets,
    listPaise: r.listPaise,
    discountPaise: r.discountPaise,
    salesPaise: r.salesPaise,
    eligiblePaise: r.eligiblePaise,
    commissionBps: r.proposed.rateBps,
    commissionPaise: r.proposed.commissionPaise,
    capPaise: q.capPaise,
    basis: q.basis,
  });
  return db.one(
    "insert into school_quotation_copies(author,school_id,offer) values ($1,$2,$3::jsonb) returning " +
      fields,
    author,
    src.school,
    JSON.stringify(selected),
  );
}

export async function savedSchoolCopies(db: DB, query: unknown) {
  const { before } = offerQuery.parse(query);
  const rows = await db.all(
    "select " +
      fields +
      " from school_quotation_copies where $1::uuid is null or serial < (select serial from school_quotation_copies where id=$1::uuid) order by serial desc limit 11",
    before ?? null,
  );
  return { items: rows.slice(0, 10), hasMore: rows.length > 10 };
}
const pdfOptions = z.strictObject({ download: z.literal("1").optional() });
export async function readSchoolCopy(db: DB, id: string, query: unknown) {
  pdfOptions.parse(query);
  savedOffer.shape.id.parse(id);
  const row = await db.one(
    "select " + fields + " from school_quotation_copies where id=$1::uuid",
    id,
  );
  check(row, "QUOTATION_NOT_FOUND", 404);
  return savedOffer.parse({ ...row, issued: row.issued.toISOString() });
}
