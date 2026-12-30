import { requireExplicitAction } from "./explicitAction";
import { Count } from "./Custody";
import { type Piece, countTotal } from "../../packages/cash";
import React, { useEffect, useState } from "react";
import { call } from "../../packages/api-client/browser";
import { useDeskPosting, type SubmitPosting } from "./useDeskPosting";
import { useTask, stamp } from "../../packages/ui/shared";

export function Enrollment() {
  const [token, setToken] = useState(""),
    [seed, setSeed] = useState(""),
    [done, setDone] = useState("");
  const { busy, run, alert } = useTask();
  useEffect(() => {
    const match = /^#invite=([0-9a-f]{64})$/.exec(location.hash);
    if (!match) return;
    history.replaceState(null, "", location.pathname);
    setToken(match[1]);
    setSeed(
      Array.from(
        crypto.getRandomValues(new Uint8Array(32)),
        (n) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[n % 32],
      ).join(""),
    );
  }, []);
  if (done)
    return (
      <p className="box" role="status">
        Activated {done}. Wait for a new authenticator code before signing in.
      </p>
    );
  if (!token) return null;
  return (
    <form
      className="box narrow"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        run(async () => {
          const result = await call("activate", {
            body: {
              invitation: token,
              seed,
              password: form.get("newPassword"),
              otp: form.get("code"),
            },
          });
          setToken("");
          setSeed("");
          setDone(result.userId);
        });
      }}
    >
      <h1>Activate employee access</h1>
      <p>
        Add this setup key to your authenticator using time-based codes. Keep it
        private.
      </p>
      <code style={{ overflowWrap: "anywhere" }}>{seed}</code>
      <label>
        New password, at least 15 characters
        <input
          type="password"
          name="newPassword"
          autoComplete="new-password"
          minLength={15}
          maxLength={128}
          required
        />
      </label>
      <label>
        First authenticator code
        <input name="code" inputMode="numeric" pattern="[0-9]{6}" required />
      </label>
      {alert}
      <button disabled={busy}>Activate account</button>
    </form>
  );
}

function Recovery({
  grant: g,
  submit,
  userId,
  refresh,
}: {
  grant: any;
  submit: SubmitPosting;
  userId: string;
  refresh: () => Promise<void>;
}) {
  const [pieces, setPieces] = useState<Piece[]>([]);
  const r = g.recovery;
  const lines = g.lines ?? [g];
  if (r)
    return (
      <section className="stack">
        <h3>Independent review required</h3>
        <p>
          {r.proposer} submitted {r.evidence.entries.length} unsynced receipts.
          A different administrator must verify the original records. If
          unavailable, leave this case pending.
        </p>
        <p>
          Drawer ₹{(r.evidence.cashPaise / 100).toFixed(2)} ·{" "}
          {r.evidence.deviceSecured
            ? "Device secured"
            : "Lease expired, phone missing"}
        </p>
        <p>
          {r.evidence.pieces
            ?.map((x: Piece) => "₹" + x.valuePaise / 100 + " × " + x.quantity)
            .join(", ") ??
            "Legacy total only. Decline and recount before approval."}
        </p>
        <p>{r.evidence.reason}</p>
        {r.evidence.checks?.map((x: any) => (
          <p key={x.bagId}>
            {x.bagId} ·{" "}
            {x.sample
              ? "Matched independent security seal"
              : "Intact bag ID only, no recorded serial"}
          </p>
        ))}
        {lines.map((x: any, i: number) => (
          <span key={i}>
            {x.bagId ?? "Loose"} · {x.skuId} · counted {r.evidence.counts[i]}
          </span>
        ))}
        {r.evidence.entries.map((e: any) => (
          <details key={e.sequence}>
            <summary>
              Receipt {e.sequence} · ₹{(e.totalPaise / 100).toFixed(2)}
            </summary>
            <code style={{ overflowWrap: "anywhere" }}>
              {JSON.stringify(e)}
            </code>
          </details>
        ))}
        {r.proposer === userId ? (
          <p>Waiting for another administrator to review your proposal.</p>
        ) : (
          (Array.isArray(r.evidence.pieces) ? [false, true] : [false]).map(
            (approve) => (
              <button
                key={String(approve)}
                onClick={() => {
                  const reason = prompt(
                    approve
                      ? "Enter verification reference. Approval posts missing sales, returns remaining stock and closes the drawer."
                      : "Explain why the allocation must stay quarantined.",
                  );
                  if (reason)
                    submit(() => ({
                      op: "decideRecovery",
                      id: r.id,
                      body: { approve, reason },
                      saved: () => {},
                      read: refresh,
                    }));
                }}
              >
                {approve
                  ? "Approve recovery and close drawer"
                  : "Decline and retain quarantine"}
              </button>
            ),
          )
        )}
      </section>
    );
  return (
    <form
      className="stack"
      onKeyDown={requireExplicitAction}
      onChange={(event) => {
        // Count can also contain a required empty-drawer checkbox.
        const verified = event.currentTarget.elements.namedItem("verified");
        if (verified instanceof HTMLInputElement && event.nativeEvent.target !== verified)
          verified.checked = false;
      }}
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        submit(() => {
          const entries = JSON.parse(String(data.get("entries")));
          if (!Array.isArray(entries))
            throw Error("Enter a list of receipt records.");
          const returnedBags = lines.flatMap((x: any, i: number) => {
            if (
              !x.bagId ||
              x.opened ||
              lines.findIndex((y: any) => y.bagId === x.bagId) !== i
            )
              return [];
            const bagId = String(data.get("bag" + i) ?? "").trim();
            const seal = String(data.get("seal" + i) ?? "").trim();
            if (!bagId && !seal) return [];
            if (bagId !== x.bagId)
              throw Error("Check the physical ID against the correct bag.");
            return [{ bagId, intact: true, ...(seal ? { seal } : {}) }];
          });
          const body = {
            sequence: g.nextSequence,
            entries,
            returnedBags,
            counts: lines.map((_: any, i: number) =>
              Number(data.get("line" + i)),
            ),
            pieces,
            cashPaise: countTotal(pieces),
            deviceSecured: data.has("secured"),
            verified: data.has("verified"),
            reason: data.get("reason"),
          };
          return {
            op: "requestRecovery",
            id: g.id,
            body,
            read: refresh,
            saved() {
              form.reset();
              setPieces([]);
            },
          };
        });
      }}
    >
      <h3>Reconcile revoked counter</h3>
      <p>
        Shift {g.shiftId} · Compare the original till record, sealed bags and
        physical copies. Leave the case open if any receipt or cash is
        unaccounted for.
      </p>
      <label>
        Private recovery records from receipt {g.nextSequence} onward, in
        sequence. Use [] only if there are no missing receipts.
        <textarea required name="entries" autoComplete="off" />
      </label>
      {lines.map((x: any, i: number) => (
        <label key={i}>
          {x.bagId ?? "Loose"} · {x.skuId} remaining after all sales
          <input
            required
            type="number"
            min="0"
            max={x.remaining}
            name={"line" + i}
          />
        </label>
      ))}
      {lines.map(
        (x: any, i: number) =>
          x.bagId &&
          !x.opened &&
          lines.findIndex((y: any) => y.bagId === x.bagId) === i && (
            <fieldset key={x.bagId}>
              <legend>Bag {x.bagId}</legend>
              <p>
                Leave both fields empty if the recovered sales opened this bag.
                Stop for inspection if the seal is damaged.
              </p>
              <label>
                Confirm intact bag ID
                <input name={"bag" + i} autoComplete="off" />
              </label>
              <label>
                Separate security seal, if issued
                <input name={"seal" + i} type="password" autoComplete="off" />
              </label>
            </fieldset>
          ),
      )}

      <Count pieces={pieces} set={setPieces} />
      <label>
        Evidence reference and reason
        <input name="reason" required minLength={3} maxLength={300} />
      </label>
      <label>
        <input type="checkbox" name="secured" />
        Phone physically secured and offline billing stopped
      </label>
      <label>
        <input type="checkbox" name="verified" required />
        All receipts, cash, seals and loose copies accounted for
      </label>
      <button>Submit for independent review</button>
    </form>
  );
}
const defaultDirectory = { q: "", scope: "all", page: 1 };
type Assignment = {
  id: string;
  userId: string;
  role: string;
  locationId: string;
  status: string;
  paired: boolean;
};
type Directory = typeof defaultDirectory & {
  items: Assignment[];
  hasMore: boolean;
};

export function StaffAccess({ userId }: { userId: string }) {
  const [reasons, changeReason] = useState<Record<string, string>>({});
  const escalated = (c: any) => !!c.escalation && !c.resolved;
  const [conflicts, setConflicts] = useState<any[]>([]);
  const [conflictQuery, searchConflicts] = useState("");
  const [scope, filter] = useState("ALL");
  const [notes, writeNote] = useState<Record<string, string>>({});
  const status = (c: any) =>
    c.resolved
      ? "RESOLVED"
      : c.invoiceId || c.state === "CLOSED"
        ? "READY"
        : "BLOCKED";
  const matches = conflicts.filter(
    (c) =>
      (scope === "ALL" ||
        status(c) === scope ||
        (scope === "ESCALATED" && escalated(c))) &&
      [
        c.userId,
        c.locationId,
        c.id,
        c.grantId,
        c.shiftId,
        c.code,
        c.invoiceId,
        c.intent,
        c.reviewer,
        c.escalation?.maker,
      ].some(
        (value) =>
          value &&
          String(value)
            .toLowerCase()
            .includes(conflictQuery.trim().toLowerCase()),
      ),
  );
  const blocked = conflicts.filter((c) => status(c) === "BLOCKED").length;
  const ready = conflicts.filter((c) => status(c) === "READY").length;
  const [verified, setVerified] = useState("");
  const [directory, setDirectory] = useState<Directory>();
  const [staffQuery, searchStaff] = useState("");
  const [staffScope, filterStaff] = useState("all");
  const applied = directory ?? defaultDirectory;
  const dirty = staffQuery.trim() !== applied.q || staffScope !== applied.scope;
  const [leases, setLeases] = useState<any[]>([]);
  const { busy: accessBusy, run, alert } = useTask();
  const offline = useDeskPosting("offline");
  const assignments = useDeskPosting("staff");
  const busy = accessBusy || offline.busy || assignments.busy;
  async function loadOffline() {
    const g = await call("offlineReview");
    setLeases(g.items);
    setConflicts(g.conflicts);
  }
  async function loadDirectory({ q, scope, page } = applied) {
    const result = await call("staffAccess", {
      query: { q, scope, page: String(page) },
    });
    setDirectory({
      q,
      scope,
      page: result.page,
      items: result.items,
      hasMore: result.hasMore,
    });
  }
  async function refresh() {
    const reads = [loadDirectory()];
    if (!offline.locked) reads.push(loadOffline());
    const results = await Promise.allSettled(reads);
    for (const result of results)
      if (result.status === "rejected") throw result.reason;
  }
  useEffect(() => {
    run(refresh);
  }, []);
  return (
    <section className="stack">
      <h2>Staff access</h2>
      <form
        className="box"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const otp = new FormData(form).get("otp");
          form.reset();
          run(async () => {
            await call("stepUp", { body: { otp } });
            setVerified(new Date().toLocaleTimeString());
          });
        }}
      >
        <label>
          Fresh authenticator code for privileged actions
          <input
            required
            name="otp"
            pattern="[0-9]{6}"
            autoComplete="one-time-code"
            inputMode="numeric"
          />
        </label>
        <button disabled={busy}>Verify administrator session</button>
        {verified && (
          <p role="status">Verified at {verified} for five minutes.</p>
        )}
      </form>
      {alert}
      <fieldset className="stack" disabled={accessBusy || offline.busy}>
        {assignments.feedback}
        <button
          disabled={busy || offline.locked || assignments.pending}
          onClick={() => assignments.refresh(refresh)}
        >
          Refresh access and allocations
        </button>
        <fieldset
          className="stack"
          disabled={busy || assignments.locked || offline.locked}
        >
          <form onKeyDown={requireExplicitAction}
            className="box"
            autoComplete="off"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget,
                body = Object.fromEntries(new FormData(form));
              if (
                !confirm(
                  "Invite " +
                    body.userId +
                    " as " +
                    body.role +
                    " at " +
                    body.locationId +
                    "?",
                )
              )
                return;
              assignments.submit(() => ({
                op: "inviteStaff",
                body,
                saved() {
                  form.reset();
                  searchStaff("");
                  filterStaff("all");
                },
                read: () => loadDirectory(defaultDirectory),
              }));
            }}
          >
            <label>
              Staff ID
              <input name="userId" maxLength={100} required />
            </label>
            <label>
              Verified work email
              <input name="email" type="email" maxLength={254} required />
            </label>
            <label>
              Assigned location
              <input name="locationId" maxLength={100} required />
            </label>
            <label>
              Role
              <select name="role">
                {[
                  "CASHIER",
                  "REVIEWER",
                  "PACKER",
                  "WAREHOUSE",
                  "MANAGER",
                  "ADMIN",
                ].map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
            <button disabled={busy}>Queue invitation</button>
          </form>

          <form
            role="search"
            aria-label="Staff directory"
            className="stack box"
            onSubmit={(event) => {
              event.preventDefault();
              run(() =>
                loadDirectory({
                  q: staffQuery.trim(),
                  scope: staffScope,
                  page: 1,
                }),
              );
            }}
          >
            <label>
              Find staff
              <input
                type="search"
                maxLength={100}
                autoComplete="off"
                disabled={busy}
                value={staffQuery}
                placeholder="User, assignment ID, location or role"
                onChange={(event) => searchStaff(event.target.value)}
              />
            </label>
            <label>
              Access status
              <select
                value={staffScope}
                disabled={busy}
                onChange={(event) => filterStaff(event.target.value)}
              >
                <option value="all">All assignments</option>
                <option value="active">Active staff</option>
                <option value="pending">
                  Pending invitations and delivery issues
                </option>
                <option value="closed">Disabled and revoked</option>
              </select>
            </label>
            <div className="row">
              <button disabled={busy}>Search staff</button>
              <button
                type="button"
                className="light"
                disabled={
                  busy ||
                  (!dirty &&
                    !applied.q &&
                    applied.scope === "all" &&
                    applied.page === 1)
                }
                onClick={() => {
                  searchStaff("");
                  filterStaff("all");
                  run(() => loadDirectory(defaultDirectory));
                }}
              >
                Clear staff filters
              </button>
            </div>
            {directory && (
              <>
                <small role="status" style={{ overflowWrap: "anywhere" }}>
                  {directory.items.length} shown · Page {directory.page} ·{" "}
                  {directory.scope}
                  {directory.q ? " · Matching “" + directory.q + "”" : ""}
                </small>
                {dirty && (
                  <small>
                    Apply the new search before acting on these assignments.
                  </small>
                )}
                {(directory.page > 1 || directory.hasMore) && (
                  <div className="row">
                    <button
                      type="button"
                      className="light"
                      disabled={busy || dirty || directory.page === 1}
                      onClick={() =>
                        run(() =>
                          loadDirectory({
                            ...directory,
                            page: directory.page - 1,
                          }),
                        )
                      }
                    >
                      Previous staff
                    </button>
                    <button
                      type="button"
                      className="light"
                      disabled={busy || dirty || !directory.hasMore}
                      onClick={() =>
                        run(() =>
                          loadDirectory({
                            ...directory,
                            page: directory.page + 1,
                          }),
                        )
                      }
                    >
                      Next staff
                    </button>
                  </div>
                )}
              </>
            )}
          </form>
          {directory?.items.map((s) => (
            <div className="box" key={s.id}>
              <strong>
                {s.userId} · {s.role} · {s.locationId}
              </strong>
              <p>
                {s.status}
                {s.paired ? " · Paired" : ""} · {s.id}
              </p>
              {s.userId !== userId &&
                !["DISABLED", "REVOKED"].includes(s.status) &&
                (s.status === "USED" ? ["REVOKE"] : ["REVOKE", "RESEND"]).map(
                  (action) => (
                    <button
                      disabled={busy || dirty}
                      key={action}
                      onClick={() => {
                        const reason = prompt(
                          action +
                            " for " +
                            s.userId +
                            ". Enter a reason. Revocation of active access also quarantines outstanding offline stock.",
                        );
                        if (reason)
                          assignments.submit(() => ({
                            op: "manageStaff",
                            id: s.id,
                            body: { action, reason },
                            saved: () => {},
                            read: refresh,
                          }));
                      }}
                    >
                      {action === "REVOKE"
                        ? "Revoke access"
                        : "Invalidate and requeue"}
                    </button>
                  ),
                )}
            </div>
          ))}
        </fieldset>
      </fieldset>
      <h2>
        Offline conflicts ({conflicts.filter((c) => !c.resolved).length} open)
      </h2>
      <fieldset
        className="stack"
        disabled={accessBusy || assignments.busy || assignments.locked}
      >
        {offline.feedback}
        <button
          disabled={busy || offline.pending}
          onClick={() => offline.refresh(loadOffline)}
        >
          Refresh allocations and conflicts
        </button>
        <fieldset className="stack" disabled={busy || offline.locked}>
          <div className="stack">
            <label>
              Conflict stage
              <select
                value={scope}
                disabled={busy}
                onChange={(e) => filter(e.target.value)}
              >
                <option value="ALL">All conflicts</option>
                <option value="ESCALATED">
                  Escalated and open ({conflicts.filter(escalated).length})
                </option>
                <option value="BLOCKED">Awaiting receipt or recovery</option>
                <option value="READY">Ready for reconciliation</option>
                <option value="RESOLVED">Resolved in the last 30 days</option>
              </select>
            </label>
            <label>
              Find offline conflict
              <input
                type="search"
                value={conflictQuery}
                disabled={busy}
                onChange={(e) => searchConflicts(e.target.value)}
                placeholder="Staff, location, drawer, allocation, code, intent or invoice"
              />
            </label>
            <small role="status">
              {blocked} awaiting receipt or recovery · {ready} ready for
              reconciliation · {matches.length} shown
            </small>
            {(scope !== "ALL" || conflictQuery) && (
              <button
                type="button"
                onClick={() => {
                  filter("ALL");
                  searchConflicts("");
                }}
              >
                Clear conflict filters
              </button>
            )}
          </div>
          {matches.map((c) => (
            <details key={c.id} className="box">
              <summary>
                {c.resolved
                  ? "Resolved"
                  : escalated(c)
                    ? "Open · Escalated"
                    : "Open"}{" "}
                · {c.userId} · {c.locationId} · {c.code} · {stamp(c.observed)}
              </summary>
              <p>
                {c.operation} · Allocation {c.grantId} · {c.state}
              </p>
              <p>Conflict {c.id}</p>
              <p>Drawer {c.shiftId}</p>
              <p>
                Reported sequence {c.sequence} · Server expects {c.nextSequence}
              </p>
              {c.intent && <p>Sale intent {c.intent}</p>}
              {c.invoiceId && <p>Matching posted invoice {c.invoiceId}</p>}
              {c.escalation ? (
                <p>
                  Escalated by {c.escalation.maker} ·{" "}
                  {stamp(c.escalation.raised)} · {c.escalation.reason}
                </p>
              ) : (
                !c.resolved &&
                c.userId !== userId && (
                  <form onKeyDown={requireExplicitAction}
                    onSubmit={(e) => {
                      e.preventDefault();
                      offline.submit(() => ({
                        op: "escalateOffline",
                        id: c.id,
                        body: { reason: reasons[c.id] },
                        read: loadOffline,
                        saved: () =>
                          changeReason((old) => {
                            const copy = { ...old };
                            delete copy[c.id];
                            return copy;
                          }),
                      }));
                    }}
                  >
                    <label>
                      Reason for escalation
                      <input
                        minLength={8}
                        maxLength={150}
                        required
                        value={reasons[c.id] ?? ""}
                        onChange={(e) => {
                          const text = e.target.value;
                          changeReason((old) => ({ ...old, [c.id]: text }));
                        }}
                      />
                    </label>
                    <small>
                      Another administrator must reconcile this conflict. Leave
                      out payment secrets and personal details.
                    </small>
                    <button disabled={busy}>
                      Escalate for independent review
                    </button>
                  </form>
                )
              )}
              {c.resolved ? (
                <p>
                  {stamp(c.resolved)} · {c.reviewer} · {c.reason}
                </p>
              ) : c.invoiceId || c.state === "CLOSED" ? (
                c.escalation?.maker === userId || c.userId === userId ? (
                  <p>Awaiting reconciliation by another administrator.</p>
                ) : (
                  <form onKeyDown={requireExplicitAction}
                    onSubmit={(event) => {
                      event.preventDefault();
                      const reason = new FormData(event.currentTarget).get(
                        "reason",
                      );
                      offline.submit(() => ({
                        op: "resolveOffline",
                        id: c.id,
                        body: { reason },
                        read: loadOffline,
                        saved: () =>
                          writeNote((previous) => {
                            const copy = { ...previous };
                            delete copy[c.id];
                            return copy;
                          }),
                      }));
                    }}
                  >
                    <label>
                      How were the receipt, cash and stock reconciled?
                      <input
                        required
                        name="reason"
                        minLength={8}
                        maxLength={150}
                        value={notes[c.id] ?? ""}
                        onChange={(e) => {
                          const value = e.target.value;
                          writeNote((n) => ({ ...n, [c.id]: value }));
                        }}
                      />
                    </label>
                    <button disabled={busy}>Record resolution</button>
                  </form>
                )
              ) : (
                <p>
                  Verify the original receipt and retry on the paired device.
                  For a lost device, complete supervised recovery first.
                </p>
              )}
            </details>
          ))}
          <h2>Outstanding offline stock</h2>
          {!leases.length && <p>No outstanding allocations.</p>}
          {leases.map((g) => (
            <div className="box" key={g.id}>
              <strong>
                {g.userId} · {g.locationId} ·{" "}
                {g.lines ? g.lines.length + " allocation lines" : g.skuId}
              </strong>
              {g.lines?.map((x: any, i: number) => (
                <p key={i}>
                  {x.bagId
                    ? x.bagId + (x.opened ? " opened" : " sealed")
                    : "Loose"}{" "}
                  · {x.skuId} · {x.remaining} of {x.quantity}
                </p>
              ))}
              <p>
                {g.state} · {g.remaining} units still reserved · next receipt{" "}
                {g.nextSequence}
              </p>
              <p>
                {Date.parse(g.expiresAt) < Date.now() ? "Expired" : "Expires"}{" "}
                {stamp(g.expiresAt)} · {g.id}
              </p>
              {g.state === "QUARANTINED" && (
                <Recovery
                  key={JSON.stringify([g.nextSequence, g.recovery?.id])}
                  grant={g}
                  userId={userId}
                  submit={offline.submit}
                  refresh={loadOffline}
                />
              )}
            </div>
          ))}
        </fieldset>
      </fieldset>
    </section>
  );
}
