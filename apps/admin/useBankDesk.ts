import { useMemo, useRef, useState } from "react";
import { call } from "../../packages/api-client/browser";
import { useTask } from "../../packages/ui/shared";

export type BankAction = {
  op:
    | "importBankStatement"
    | "reviewBankRow"
    | "matchSettlement"
    | "splitBankMatch";
  body: unknown;
  id?: string;
  version?: number;
};
type Pending = BankAction & { key: string };

export function useBankDesk(clearImport: () => void) {
  const { run, busy, alert } = useTask();
  const [desk, set] = useState<any>({
    items: [],
    unmatched: [],
    mappings: [],
    changes: [],
  });
  const [pending, recover] = useState<Pending>();
  const [needsRefresh, requireRefresh] = useState(false);
  const [saved, confirm] = useState("");
  const revision = useRef(0);

  const load = async () => {
    const id = ++revision.current;
    const latest = await call("bankDesk");
    if (id !== revision.current) return;
    set(latest);
    requireRefresh(false);
  };

  // Keep the exact request only while this signed-in screen is mounted.
  // A failed read after a known commit must never replay the posting.
  const submit = (request: Pending) =>
    run(async () => {
      const { op, ...options } = request;
      confirm("");
      try {
        await call(op, options);
      } catch (error: any) {
        if (
          !error.status ||
          error.status >= 500 ||
          error.status === 408 ||
          error.status === 429
        ) {
          recover(request);
          return;
        }
        recover(undefined);
        throw error;
      }
      recover(undefined);
      if (op === "importBankStatement") clearImport();
      requireRefresh(true);
      try {
        await load();
        confirm(
          op === "importBankStatement"
            ? "Statement imported for independent review."
            : "Bank action saved.",
        );
      } catch {
        // The desk stays read-only until a new snapshot is available.
      }
    });
  const act = (action: BankAction) => {
    if (!pending && !needsRefresh)
      return submit({ ...action, key: crypto.randomUUID() });
  };

  // A journal reserved for a direct match cannot also be used in a split.
  // Build these lists once per snapshot instead of per statement and keystroke.
  const journals = useMemo(() => {
    const direct = new Set<string>(
      desk.items.flatMap((row: any) => row.candidates),
    );
    const index = new Map<string, any[]>();
    const key = (row: any) =>
      JSON.stringify([row.account, row.rail, row.direction]);
    for (const entry of desk.unmatched) {
      if (!entry.account || entry.reversalOf || direct.has(entry.journalId))
        continue;
      const group = key(entry);
      if (!index.has(group)) index.set(group, []);
      index.get(group)!.push(entry);
    }
    return (row: any) => index.get(key(row)) ?? [];
  }, [desk]);

  return {
    desk,
    journals,
    busy,
    saved,
    alert,
    needsRefresh,
    act,
    load,
    refresh: () => !pending && run(load),
    retry: pending ? () => submit(pending) : undefined,
  };
}
