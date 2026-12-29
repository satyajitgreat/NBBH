import { useMemo, useRef, useState } from "react";
import { call } from "../../packages/api-client/browser";
import { useDeskPosting } from "./useDeskPosting";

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

export function useBankDesk(clearImport: () => void) {
  const { submit, busy, feedback, pending, locked, refresh } = useDeskPosting("statement");
  const [desk, set] = useState<any>({
    items: [],
    unmatched: [],
    mappings: [],
    changes: [],
  });
  const [saved, confirm] = useState("");
  const revision = useRef(0);

  const load = async () => {
    const id = ++revision.current;
    const latest = await call("bankDesk");
    if (id !== revision.current) return;
    set(latest);
  };

  const act = (action: BankAction) =>
    submit(() => {
      confirm("");
      return {
        ...action,
        saved: () => {
          if (action.op === "importBankStatement") clearImport();
          confirm(action.op === "importBankStatement"
            ? "Statement imported for independent review."
            : "Bank action saved.");
        },
        read: load,
      };
    });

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
    feedback,
    pending,
    locked,
    act,
    load,
    refresh: () => refresh(load),
  };
}
