import { calendarDate } from "./calendar.ts";
import {z} from "zod";
const kind=z.enum(["CUSTOMER","SUPPLIER"]);
export const statementQuery=z.strictObject({
  kind, code:z.string().trim().min(1).max(200),
  start:calendarDate.optional(), end:calendarDate.optional()
});
export const partyStatement=z.object({
  kind,code:z.string(),label:z.string(),start:z.iso.date().nullable(),end:z.iso.date().nullable(),
  expected:z.int().nullable(),opening:z.int(),increases:z.int(),decreases:z.int(),closing:z.int(),
  entries:z.array(z.object({
    journal:z.string(),day:z.iso.date(),reference:z.string(),activity:z.string(),
    amount:z.int(),change:z.int(),balance:z.int()
  })),
  history:z.array(z.object({
    day:z.iso.date(),event:z.string(),reference:z.string(),source:z.string(),
    sku:z.string().nullable(),quantity:z.int().nullable(),
    previousPaise:z.int().nullable(),unitPaise:z.int().nullable()
  })),
  revisions:z.array(z.object({revision:z.int(),day:z.iso.date(),label:z.string(),reference:z.string()}))
});
export const archiveQuery=statementQuery.pick({kind:true,code:true}).extend({snapshot:z.uuid().optional()});
const previewDigest=z.string().regex(/^[a-f0-9]{64}$/);
export const statementPreview=partyStatement.extend({previewDigest});
export const freezeQuery=statementQuery.extend({previewDigest,end:calendarDate,opening:z.int(),closing:z.int()});
export const verifyQuery=z.strictObject({snapshot:z.uuid(),opening:z.int(),closing:z.int(),
  evidence:z.string().trim().min(3).max(120),approve:z.boolean()});
export const snapshotId=z.object({id:z.uuid()});
export const archiveResult=z.object({
  records:z.array(z.object({id:z.uuid(),captured:z.iso.datetime(),start:z.iso.date().nullable(),end:z.iso.date(),
    own:z.boolean(),approved:z.boolean().nullable(),decided:z.iso.datetime().nullable()})),
  report:partyStatement.nullable()
});
export type StatementArchive=z.infer<typeof archiveResult>;
export type PartyStatement=z.infer<typeof partyStatement> & {previewDigest?:string};
