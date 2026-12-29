import {PrintLanguage} from "./PrintLanguage";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { call } from "../../packages/api-client";
import type { Recording } from "../../packages/training";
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
  downloadTrainingReceipts,
  indexRecords,
} from "./WorkflowRecords";

// Live refreshes and replay never overlap. In replay even the log and CSV
// are limited to the visible prefix of the frozen server snapshot.
type Player = { pos: number; playing: boolean };
export type WorkflowProps = {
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
export function Workflow({ user, navigate, recording, initial }: WorkflowProps & {
  recording?: Recording;
  initial?: number;
}) {
  const [lang,setLang]=useState("en");
  const [live, show] = useState<Snapshot>();
  const data = recording?.workflow ?? live;
  const [error, fail] = useState(""),
    [loading, busy] = useState(false);
  const [school, choose] = useState(""),
    [recipe, select] = useState("");
  const [player, play] = useState<Player | null>(
    initial === undefined ? null : { pos: initial, playing: false }
  ),
    [speed, rate] = useState(1);
  const seq = useRef(0);
  const pending = useRef<AbortController | null>(null);
  const refresh = useCallback(async () => {
    if (pending.current) return;
    const n = ++seq.current;
    const controller = new AbortController();
    pending.current = controller;
    const timeout = setTimeout(() => controller.abort(), 30000);
    busy(true);
    try {
      const result = (await call("schoolWorkflow", { signal: controller.signal })) as Snapshot;
      if (n === seq.current) {
        show(result);
        fail("");
      }
    } catch (e: any) {
      if (n === seq.current) {
        if (e.status === 401 || e.status === 403) show(undefined);
        fail(controller.signal.aborted ? "Workflow refresh timed out. Retry when connected." : explain(e));
      }
    } finally {
      clearTimeout(timeout);
      if (pending.current === controller) pending.current = null;
      if (n === seq.current) busy(false);
    }
  }, []);
  const frozen = !!recording || player !== null;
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
      pending.current?.abort();
      pending.current = null;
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
  const steps = recording && !filtered ? recording.report.steps : undefined;
  const milestone = steps?.find((s) => s.count === pos + 1);
  const caption = steps && pos === end
    ? "All " + recording?.receipts.length + " sets acknowledged"
    : milestone?.tag;
  const {
    lanes,
    total: t,
    open,
  } = useMemo(
    () => project(plans, data?.bins ?? [], events.slice(0, pos + 1)),
    [data, plans, events, pos],
  );
  const visible = rows.slice(0, pos + 1);
  const now = Date.parse((frozen ? row?.e.at : data?.asOf) ?? "");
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
      (milestone ? 2200 : duration(row.e)) / speed,
    );
    return () => clearTimeout(tick);
  }, [player, row, pos, end, speed, milestone]);
  const focus = useRef<HTMLDivElement>(null);
  const stageStarts = stages.map((_, j) =>
    events.findIndex((e) => stageOf(e) === j),
  );
  const admin = user.role === "ADMIN";
  const schoolTrips = t.school;
  const onward = t.received - schoolTrips.received;
  const awaitingReturn = schoolTrips.rejections - schoolTrips.returns;
  const awaitingDispatch =
    schoolTrips.returns - (schoolTrips.attempts - schoolTrips.originals);
  const tiles = [
    [filtered ? "Assigned books" : "Books in", filtered ? t.assigned : t.books],
    ["Sorted sets", t.sorted],
    ["Pack actions", t.packed],
    ["School dispatches", schoolTrips.attempts],
    ["School receipts", schoolTrips.received],
  ];
  return (
    <section className="wf stack">
      {!recording && <div className="row">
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
              <button className="soft" onClick={() => navigate("Eastern Carrier replay")}>
                Eastern Carrier demo
              </button>
              <button className="light" disabled={loading} onClick={refresh}>
                Refresh workflow
              </button>
              <button disabled={!row} onClick={() => jump(0, true)}>
                Replay workflow
              </button>
            </>
          )}
        </div>
      </div>}
      {error && (
        <p role="alert" className="error">
          Could not refresh workflow records. {error}
        </p>
      )}
      {!data && !error && <p role="status">Loading workflow records…</p>}
      {data && (
        <>
          {(!frozen || recording) && (
            <div className="wf-filters">
              <label>
                School
                <select
                  value={school}
                  onChange={(e) => {
                    play(null);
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
                <select value={recipe} onChange={(e) => { play(null); select(e.target.value); }}>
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
          {steps && (
            <div className="actions wf-moments">
              <select aria-label="Jump to milestone" value={milestone?.count ?? ""}
                onChange={e => jump(Number(e.target.value) - 1)}>
                <option value="" disabled>Jump to a milestone</option>
                {steps.map(s => <option value={s.count} key={s.count}>{s.count} · {s.tag}</option>)}
              </select>
              <button className="light" onClick={() => jump(steps[2].count - 1)}>10-book shortage</button>
              <button className="light" onClick={() => jump(steps[4].count - 1)}>RV-05-B complete</button>
            </div>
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
            <Focus row={row} caption={caption} />
          ) : (
            <p className="box">No workflow events for this selection yet.</p>
          )}
          {(player || recording) && row && (
            <div className="wf-player">
              <div className="actions">
                <button
                  onClick={() => jump(pos === end ? 0 : pos, !player?.playing)}
                >
                  {pos === end
                    ? recording ? filtered ? "Replay selection" : "Replay all" : "Restart"
                    : player?.playing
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
                {recording && <button className="light" onClick={() => jump(end)}>Final totals</button>}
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
          <section className="wf-checks" aria-label="Delivery reconciliation">
            <div className="wf-equation">
              <span><b>{schoolTrips.attempts}</b> dispatches</span>
              <span>− <b>{schoolTrips.rejections}</b> rejected</span>
              <span>− <b>{schoolTrips.inTransit}</b> in transit</span>
              <span>= <b>{schoolTrips.received}</b> received</span>
            </div>
            <p>
              Original dispatches <strong>{schoolTrips.originals}</strong> · Replacements sent{" "}
              <strong>{schoolTrips.attempts - schoolTrips.originals}</strong> · Replacements received{" "}
              <strong>{schoolTrips.replacementsReceived}</strong> · Seals matched <strong>{schoolTrips.matched}</strong>
            </p>
            <p>
              Warehouse returns <strong>{schoolTrips.returns}</strong> · Blocked receipt attempts{" "}
              <strong>{t.denied}</strong> · Overdue trips <strong>{late}</strong>
            </p>
            {(onward>0 || open.size>schoolTrips.inTransit) &&
              <p>Onward transfers · {onward} received · {open.size-schoolTrips.inTransit} in transit</p>}
            {!filtered && t.booked > 0 && (
              <p>
                {t.cartons} / {t.booked} cartons checked · {t.atDock} awaiting
                sort · {t.review} {t.review === 1 ? "copy" : "copies"} flagged
                for review · {t.recounted} received after recount ·{" "}
                {t.handedBack} handed back
              </p>
            )}
            {t.target > 0 && (
              <p>
                Bin targets · {t.sorted} / {t.target} sets covered ·{" "}
                {t.target - t.sorted} still needed
              </p>
            )}
            {!!t.retired && (
              <p>
                {t.retired} {t.retired === 1 ? "bag" : "bags"} unpacked or
                repacked
              </p>
            )}
            {schoolTrips.rejections > 0 &&
              !recipe &&
              (awaitingReturn > 0 || awaitingDispatch > 0) && (
                <p className="note">
                  {awaitingReturn} awaiting warehouse return ·{" "}
                  {awaitingDispatch} awaiting replacement dispatch
                </p>
              )}
            {recipe && schoolTrips.rejections > 0 && (
              <small>
                Replacements can move to the correct class. Clear the booklist
                filter to check outstanding returns for the school.
              </small>
            )}
            {t.received > t.matched && (
              <p className="note">
                {t.received - t.matched} receipts have no matching seal
                evidence.
              </p>
            )}
          </section>
          <div className="row">
            <h2>School &amp; class register</h2>
            <PrintLanguage value={lang} onChange={setLang}/>
            <button
              className="light"
              disabled={!t.received}
              onClick={() => {
                if (!recording) return exportReceipts(visible, data.asOf,lang);
                const ids = new Set(visible.map(r => r.e.id));
                downloadTrainingReceipts(recording.receipts.filter(r => ids.has(r.receipt.id)),lang);
              }}
            >
              Receipts CSV
            </button>
          </div>
          <SchoolRegister lanes={lanes} current={row?.plan} />
          <small>
            Totals cover {recording ? "the selected training records" : admin ? "all sites" : "this location’s records"}. Bin
            coverage uses current targets, including books sent to packing. Pack
            actions include replacements. A blocked scan creates no receipt.
            Onward transfers are shown separately. Packing uses shared stock, so
            a bin placement does not identify a specific bag.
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
