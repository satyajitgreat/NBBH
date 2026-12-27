import type { Pool } from "pg";
import { build, ledgerAliases } from "./build.js";

// Validate every applied migration including unexpected newer files. A
// process built against a different schema cannot start or pass readiness.
export async function compatible(pool: Pool, hosted: boolean) {
  const result = await pool.query(`
    select count(*)::int n, encode(sha256(convert_to(string_agg(name||':'||coalesce($1::jsonb->>(name||':'||hash),hash),chr(10) order by name collate "C"),'UTF8')),'hex') signature,
      has_table_privilege(current_user,'public.users','SELECT') can_read,
      has_table_privilege(current_user,'public.migrations','INSERT, UPDATE, DELETE, TRUNCATE') can_change
    from public.migrations`,[JSON.stringify(ledgerAliases)]);
  const row = result.rows[0];
  return (
    row.n === build.migrations &&
    row.signature === build.schemaDigest &&
    row.can_read &&
    (!hosted || !row.can_change)
  );
}
