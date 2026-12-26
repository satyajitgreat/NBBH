import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { call } from "../../packages/api-client";
import type {
  Workflow as Snapshot,
  WorkflowEvent,
} from "../../packages/contracts/workflow";
import {
  stages,
  stageOf,
  recipeOf,
  timeline,
  project,
} from "../../packages/workflow";
import { stamp, explain } from "../../packages/ui/shared";
import { classNameFor } from "./SchoolRecords";
import {
  Focus,
  Log,
  SchoolRegister,
  describeRecords,
  exportReceipts,
  indexRecords,
} from "./WorkflowRecords";

// Live refreshes and replay never overlap. In replay even the log and CSV
// are limited to the visible prefix of the frozen server snapshot.
type Player = { pos: number; playing: boolean };
type Props = {
  user: { role: string; locations: string[] };
  navigate: (view: string) => void;
};
function duration(e: WorkflowEvent) {
  switch (e.kind) {
    case "LOAD":
    case "ETA":
    case "CARTON":
    case "DOCK_CHECK":
    case "DOCK_REVIEW":
    case "BATCH":
    case "DENIED":
      return 2850;
    case "PLACE":
    case "PICK":
    case "SHELF":
    case "RELEASE":
      return 1750;
    case "SEND":
    case "ACK":
      return 950;
    case "PACK":
    case "INSPECT":
      return 150;
    default:
      return 280;
  }
}
export function Workflow({ user, navigate }: Props) {
  const [data, show] = useState<Snapshot>();
  const [error, fail] = useState(""),
    [loading, busy] = useState(false);
  const [school, choose] = useState(""),
    [recipe, select] = useState("");
  const [player, play] = useState<Player | null>(null),
    [speed, rate] = useState(1);
  const seq = useRef(0);
  const refresh = useCallback(async () => {
    const n = ++seq.current;
    busy(true);
    try {
      const result = (await call("schoolWorkflow")) as Snapshot;
      if (n === seq.current) {
        show(result);
        fail("");
      }
    } catch (e: any) {
      if (n === seq.current) {
        if (e.status === 401 || e.status === 403) show(undefined);
        fail(explain(e));
      }
    } finally {
      if (n === seq.current) busy(false);
    }
  }, []);
  const frozen = player !== null;
  useEffect(() => {
    if (frozen) return;
    const poll = () => {
      if (!document.hidden) void refresh();
    };
    poll();
    const timer = setInterval(poll, 15000);
    document.addEventListener("visibilitychange", poll);
    return () => {
      seq.current++;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [refresh, frozen]);
  const reset = () => {
    play(null);
    choose("");
    select("");
  };
  const sorted = useMemo(() => (data ? timeline(data) : []), [data]);
  const schools = useMemo(
    () => [...new Map(data?.plans.map((p) => [p.schoolId, p.school]))],
    [data],
  );
  const classes = useMemo(
    () => data?.plans.filter((p) => !school || p.schoolId === school) ?? [],
    [school, data],
  );
  const plans = useMemo(
    () => classes.filter((p) => !recipe || p.id === recipe),
    [classes, recipe],
  );
  const filtered = !!(school || recipe);
  const events = useMemo(() => {
    if (!filtered) return sorted;
    const ids = new Set(plans.map((p) => p.id));
    return sorted.filter((e) => ids.has(recipeOf(e) ?? ""));
  }, [sorted, plans, filtered]);
  const rows = useMemo(
    () => (data ? describeRecords(events, indexRecords(data)) : []),
    [events, data],
  );
  const end = events.length - 1,
    pos = player?.pos ?? end;
  const row = rows[pos];
  const {
    lanes,
    total: t,
    open,
  } = useMemo(
    () => project(plans, data?.bins ?? [], events.slice(0, pos + 1)),
    [data, plans, events, pos],
  );
  const visible = rows.slice(0, pos + 1);
  const now = Date.parse((player ? row?.e.at : data?.asOf) ?? "");
  const late = [...open.values()].filter(
    (e) => Date.parse(e.expectedAt) < now,
  ).length;
  const jump = (i: number, playing = false) => {
    if (i < 0 || i > end) return;
    seq.current++;
    busy(false);
    play({ pos: i, playing: playing && i < end });
  };
  useEffect(() => {
    if (!player?.playing || !row) return;
    const tick = setTimeout(
      () => play({ pos: pos + 1, playing: pos + 1 < end }),
      duration(row.e) / speed,
    );
    return () => clearTimeout(tick);
  }, [player, row, pos, end, speed]);
  const focus = useRef<HTMLDivElement>(null);
  const stageStarts = stages.map((_, j) =>
    events.findIndex((e) => stageOf(e) === j),
  );
  const admin = user.role === "ADMIN";
  const tiles = [
    [filtered ? "Assigned books" : "Books in", filtered ? t.assigned : t.books],
    ["Sorted sets", t.sorted],
    ["Packed", t.packed],
    ["Dispatched", t.sent],
    ["Received", t.received],
  ];
  return (
    <section className="wf stack">
      <div className="row">
        <div>
          <span className="tag">
            {frozen
              ? "Read-only replay"
              : error
                ? "Refresh needed"
                : "Live workflow"}{" "}
            · {admin ? "All locations" : user.locations[0]}
          </span>
          <h2>From dock to classroom</h2>
          {data && (
            <small>
              {frozen ? "Snapshot" : "Updated"} {stamp(data.asOf)}
            </small>
          )}
        </div>
        <div className="actions">
          {frozen ? (
            <button onClick={() => play(null)}>Back to live</button>
          ) : (
            <>
              <button className="light" disabled={loading} onClick={refresh}>
                Refresh workflow
              </button>
              <button disabled={!row} onClick={() => jump(0, true)}>
                Replay workflow
              </button>
            </>
          )}
        </div>
      </div>
      {error && (
        <p role="alert" className="error">
          Could not refresh workflow records. {error}
        </p>
      )}
      {!data && !error && <p role="status">Loading workflow records…</p>}
      {data && (
        <>
          {!frozen && (
            <div className="wf-filters">
              <label>
                School
                <select
                  value={school}
                  onChange={(e) => {
                    choose(e.target.value);
                    select("");
                  }}
                >
                  <option value="">All schools</option>
                  {schools.map(([id, name]) => (
                    <option key={id} value={id}>
                      {name} · {id}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Class and booklist
                <select value={recipe} onChange={(e) => select(e.target.value)}>
                  <option value="">All classes</option>
                  {classes.map((p) => (
                    <option value={p.id} key={p.id}>
                      {p.school} · {classNameFor(p)} · {p.id}
                    </option>
                  ))}
                </select>
              </label>
              {filtered && (
                <button className="soft" onClick={reset}>
                  Clear filters
                </button>
              )}
            </div>
          )}
          {filtered && (
            <small>
              {recipe
                ? plans[0]?.school +
                  " · " +
                  (plans[0] ? classNameFor(plans[0]) : recipe)
                : schools.find(([id]) => id === school)?.[1]}{" "}
              · School selections start with recorded allocations. Clear filters
              to see unsorted cartons.
            </small>
          )}
          <div className="wf-stages" ref={focus}>
            {stages.map((label, i) => (
              <button
                key={label}
                className={row && stageOf(row.e) === i ? "active" : "soft"}
                disabled={stageStarts[i] < 0}
                title={"Replay from first " + label.toLowerCase() + " record"}
                onClick={() => jump(stageStarts[i])}
              >
                {label}
              </button>
            ))}
          </div>
          {row ? (
            <Focus row={row} />
          ) : (
            <p className="box">No workflow events for this selection yet.</p>
          )}
          {player && row && (
            <div className="wf-player">
              <div className="actions">
                <button
                  onClick={() => jump(pos === end ? 0 : pos, !player.playing)}
                >
                  {pos === end
                    ? "Restart"
                    : player.playing
                      ? "Pause replay"
                      : "Play replay"}
                </button>
                <button
                  className="light"
                  disabled={pos === 0}
                  onClick={() => jump(pos - 1)}
                >
                  Previous
                </button>
                <button
                  className="light"
                  disabled={pos === end}
                  onClick={() => jump(pos + 1)}
                >
                  Next
                </button>
                <select
                  aria-label="Replay speed"
                  value={speed}
                  onChange={(e) => rate(Number(e.target.value))}
                >
                  {[0.5, 1, 2, 4].map((n) => (
                    <option value={n} key={n}>
                      {n}×
                    </option>
                  ))}
                </select>
                <b>
                  Event {pos + 1} / {events.length}
                </b>
              </div>
              <input
                aria-label="Workflow event"
                min={0}
                max={end}
                type="range"
                value={pos}
                onChange={(e) => jump(Number(e.target.value))}
              />
              <small>
                Playback follows recorded order with compressed intervals. Stock
                and receipts stay unchanged.
              </small>
            </div>
          )}
          <div className="wf-metrics">
            {tiles.map(([label, n]) => (
              <div key={label}>
                <span>{label}</span>
                <b>{n}</b>
              </div>
            ))}
          </div>
          <div>
            {!filtered && t.booked > 0 && (
              <p>
                {t.cartons} / {t.booked} cartons checked · {t.atDock} awaiting
                sort · {t.review} {t.review === 1 ? "copy" : "copies"} flagged
                for review · {t.recounted} received after recount · {t.handedBack} handed back
              </p>
            )}
            {t.target > 0 && (
              <p>
                Bin targets · {t.sorted} / {t.target} sets covered ·{" "}
                {t.target - t.sorted} still needed
              </p>
            )}
            <p>
              {open.size} in transit · {late} overdue · {t.matched} seals
              matched · {t.denied} declined receipt{" "}
              {t.denied === 1 ? "attempt" : "attempts"}
            </p>
            {t.received > t.matched && (
              <p className="note">
                {t.received - t.matched} receipts have no matching seal
                evidence.
              </p>
            )}
          </div>
          <div className="row">
            <h2>School &amp; class register</h2>
            <button
              className="light"
              disabled={!t.received}
              onClick={() => exportReceipts(visible, data.asOf)}
            >
              Receipts CSV
            </button>
          </div>
          <SchoolRegister lanes={lanes} current={row?.plan} />
          <small>
            Totals cover {admin ? "all sites" : "this location’s records"}. Bin
            coverage uses current targets, including books sent to packing.
            Packs count completed pack actions. Each onward transfer counts
            separately. Packing uses shared stock, so a bin placement does not
            identify a specific bag.
          </small>
          <Log
            key={school + "/" + recipe}
            rows={visible}
            jump={(i) => {
              jump(i);
              focus.current?.scrollIntoView({ block: "start" });
            }}
          />
          {!frozen && (
            <div className="actions">
              <b>Open staff desk</b>
              {[
                "Carton sorting",
                "Stock control",
                "Packing & dispatch",
                "School receiving",
              ].map((name) => (
                <button
                  className="light"
                  key={name}
                  aria-label={"Open " + name}
                  onClick={() => navigate(name)}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
