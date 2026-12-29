import { requireExplicitAction, resetVerification } from "./explicitAction";
import { Scanner } from "./Scanner";
import React, { useRef, useState } from "react";
import { stamp } from "../../packages/ui/shared";
import { call } from "../../packages/api-client";

function Observation({ title, result }: { title: string; result: any }) {
  return (
    <div className="line stack">
      <b>
        {title} · {result.count} observed
      </b>
      <span>
        Missing ({result.missing.length}) ·{" "}
        {result.missing.join(", ") || "None"}
      </span>
      <span>
        Unexpected ({result.unexpected.length}) ·{" "}
        {result.unexpected.join(", ") || "None"}
      </span>
      {result.serialIssues && (
        <span>
          Missing, incorrect or unrecorded serials ·{" "}
          {result.serialIssues.join(", ") || "None"}
        </span>
      )}
    </div>
  );
}

export function SealCounts({
  items,
  user,
  run,
  load,
}: {
  items: any[];
  user: any;
  run: (job: () => Promise<void>) => void;
  load: () => Promise<void>;
}) {
  const [notes, set] = useState<Record<string, string>>({});
  const intents = useRef(
    new WeakMap<HTMLFormElement, { signature: string; key: string }>(),
  );
  const admin = user.role === "ADMIN";
  function submit(
    e: React.FormEvent<HTMLFormElement>,
    op: "beginSeals" | "countSeals" | "abandonSeals",
    row?: any,
  ) {
    e.preventDefault();
    const form = e.currentTarget,
      data = new FormData(form);
    const reason = String(data.get("reason") || "").trim();
    const entries = splitCount(notes[row?.id] ?? "");
    const scanned = entries.map((x) => x[0]);
    const serials = entries.map((x) => x[1] || null);
    const body =
      op === "beginSeals"
        ? { reference: String(data.get("reference")).trim() }
        : op === "abandonSeals"
          ? { reason }
          : { scanned, serials, checked: true, reason };
    const signature = JSON.stringify([op, row?.id, row?.version, body]);
    if (intents.current.get(form)?.signature !== signature)
      intents.current.set(form, { signature, key: crypto.randomUUID() });
    run(async () => {
      if (op === "countSeals" && new Set(scanned).size !== scanned.length)
        throw Error("Duplicate seal. Check the list before submitting.");
      if (
        op === "countSeals" &&
        entries.some((row) => row.length > 2 || row.some((s) => !validId(s)))
      )
        throw Error("Enter a bag ID alone or bag ID | serial, one per line.");
      if (
        op !== "beginSeals" &&
        !confirm(
          op === "countSeals"
            ? "Submit " +
                scanned.length +
                " observed seals for " +
                row.reference +
                "?"
            : "Abandon this count and require a fresh count?",
        )
      )
        return;
      await call(op, {
        id: row?.id,
        version: row?.version,
        key: intents.current.get(form)!.key,
        body,
      });
      form.reset();
      intents.current.delete(form);
      if (row) set((prev) => ({ ...prev, [row.id]: "" }));
      await load();
    });
  }
  return (
    <details className="box">
      <summary>Physical seal counts</summary>
      <p>
        Pause bag movements. Include all intact seals physically held here,
        including reserved bags. Exclude in-transit, opened and sold bags. Count
        loose copies separately.
      </p>
      {!admin && !items.some((x) => ["OPEN", "RECOUNT"].includes(x.state)) && (
        <form onKeyDown={requireExplicitAction} className="stack" onSubmit={(e) => submit(e, "beginSeals")}>
          <label>
            Seal count reference
            <input required name="reference" maxLength={100} />
          </label>
          <button>Start blind seal count</button>
        </form>
      )}
      {items.map((c) => {
        const observer = c.counter === user.userId;
        const canRead =
          c.state === "OPEN" ? observer : c.state === "RECOUNT" && !observer;
        const open = c.state === "OPEN" || c.state === "RECOUNT";
        return (
          <article
            className="box stack"
            key={c.id + ":" + c.version}
            style={{ overflowWrap: "anywhere" }}
          >
            <b>
              {c.reference} · {c.loc} · {c.state}
            </b>
            <small>
              {stamp(c.created)} · {c.counter}{" "}
              {c.reviewer && " / " + c.reviewer}
            </small>
            {canRead && (
              <form onKeyDown={requireExplicitAction}
                className="stack"
                onChange={resetVerification}
                onSubmit={(e) => submit(e, "countSeals", c)}
              >
                <p>
                  Scan the bag QR first. If it carries a separate security
                  serial, scan that serial next. For unsampled bags with no
                  separate serial, enter the bag ID alone.
                </p>
                <Scanner
                  label="Scan bag for count"
                  onCode={(code) => {
                    if (
                      splitCount(notes[c.id] ?? "").some((x) => x[0] === code)
                    ) {
                      run(async () => {
                        throw Error(
                          "Seal already counted. Check the physical label.",
                        );
                      });
                      return;
                    }
                    set((prev) => ({
                      ...prev,
                      [c.id]: [prev[c.id], code].filter(Boolean).join("\n"),
                    }));
                  }}
                />
                <Scanner
                  label="Scan serial for last bag"
                  onCode={(code) => {
                    const rows = splitCount(notes[c.id] ?? "");
                    const last = rows[rows.length - 1];
                    if (
                      !last ||
                      last.length !== 1 ||
                      !validId(last[0]) ||
                      last[0].toUpperCase() === code.toUpperCase()
                    ) {
                      run(async () => {
                        throw Error(
                          "Scan a bag first, then its separate security serial. Check the last line.",
                        );
                      });
                      return;
                    }
                    last.push(code);
                    set((prev) => ({
                      ...prev,
                      [c.id]: rows.map((r) => r.join(" | ")).join("\n"),
                    }));
                  }}
                />
                <label>
                  Observed bag IDs and seal serials
                  <textarea
                    rows={5}
                    spellCheck={false}
                    autoComplete="off"
                    value={notes[c.id] ?? ""}
                    onChange={(e) => set({ ...notes, [c.id]: e.target.value })}
                    placeholder="BAG01 | SEAL01&#10;BAG02"
                  />
                </label>
                <small>
                  {splitCount(notes[c.id] ?? "").length} entries · One bag per
                  line. Leave blank only for zero bags.
                </small>
                <label>
                  Count notes
                  <input name="reason" required minLength={3} maxLength={300} />
                </label>
                <label>
                  <input key={notes[c.id] ?? ""} type="checkbox" required /> I counted the physical
                  seals independently.
                </label>
                <button>
                  {c.state === "OPEN"
                    ? "Submit seal count"
                    : "Submit independent recount"}
                </button>
              </form>
            )}
            {open && !canRead && (
              <p>
                {observer
                  ? "Awaiting a different observer."
                  : "Awaiting the original counter."}
              </p>
            )}
            {open && admin && (
              <details>
                <summary>Abandon count</summary>
                <form onKeyDown={requireExplicitAction}
                  className="stack"
                  onSubmit={(e) => submit(e, "abandonSeals", c)}
                >
                  <label>
                    Reason for abandonment
                    <input required name="reason" minLength={3} />
                  </label>
                  <button>Require fresh count</button>
                </form>
              </details>
            )}
            {!open && <small>{c.reason}</small>}
            {c.first && (
              <>
                <strong>Expected {c.expected} intact bags</strong>
                <small>
                  {c.serialsOnFile == null
                    ? "Historical count · Bag IDs only"
                    : c.serialsOnFile +
                      " with a recorded serial · " +
                      (c.expected - c.serialsOnFile) +
                      " bag IDs only"}
                </small>
                <Observation title="First count" result={c.first} />
                <Observation title="Recount" result={c.second} />
              </>
            )}
            {c.state === "INVESTIGATE" && (
              <p>
                Check each exception against packing, transfer and sale records.
                Stock remains unchanged. Count again after investigation.
              </p>
            )}
            {["STALE", "ABANDONED"].includes(c.state) && (
              <p>Start a fresh count before closing.</p>
            )}
          </article>
        );
      })}
    </details>
  );
}

const validId = (s: string) => /^[\w.-]{1,100}$/.test(s);
function splitCount(text: string) {
  return text
    .trim()
    .replace(/[ \t]*\|[ \t]*/g, "|")
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((row) => row.split("|"));
}
