import React, { useEffect, useRef, useState } from "react";
import { call } from "../../packages/api-client/browser";
import {
  copper,
  type Lookup,
  type Recovery,
  type Scenario,
  studySources,
  tableLinks,
  type SourceReport,
} from "../../packages/contracts/studySources";
import {
  outageMessage,
  stillUnavailable,
} from "../../packages/contracts/studyRecovery";
import styles from "./studySources.module.css";
import { RecoveryTour } from "../../packages/ui/RecoveryTour";
import { recoveryRuns } from "./recoveryRuns";
import { SavedWalkthrough } from "./SavedWalkthrough";

const time = (s: string) =>
  new Date(s).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }) + " IST";
const states = {
  disabled: "Online sources are switched off in the family portal.",
  disconnected:
    "The family portal did not respond with a valid report. Check the service and its monitor key, then refresh.",
  unconfigured:
    "Connect the API and family portal with a shared study monitor key to start monitoring.",
  ready: "",
};

function Trace({
  row,
  mode,
}: {
  row: Lookup;
  mode?: "single" | "double" | "outage";
}) {
  const selected = row.accepted;
  return (
    <>
      <ol className={styles.steps}>
        {row.attempts.map(({ source, at, status, validated }, i) => {
          const simulated =
            !!mode &&
            (mode === "outage" ||
              source === "PubChem" ||
              (mode === "double" && source === "CIAAW"));
          const state =
            status === 200 && !validated ? "200 · rejected" : String(status);
          return (
            <li key={i}>
              <span>+{at} ms</span>
              <strong>
                {source}
                {source === "PubChem" && i > 0 ? " · Retry " + i : ""}
              </strong>
              <span
                className={
                  validated
                    ? styles.good
                    : status === "waiting"
                      ? styles.pending
                      : styles.bad
                }
              >
                {simulated ? "Simulated" : "Live"} · {state}
              </span>
            </li>
          );
        })}
      </ol>
      <div className={styles.outcome}>
        {selected && row.retrieved ? (
          <>
            <a
              href={tableLinks[selected]}
              target="_blank"
              rel="noopener noreferrer"
            >
              {selected} table ↗
            </a>{" "}
            verified · {time(row.retrieved)}
          </>
        ) : row.elapsed === null ? (
          "Checking the publisher…"
        ) : (
          "No validated table."
        )}
      </div>
    </>
  );
}
function Drill({ mode, test }: { mode: "single" | "double"; test?: Scenario }) {
  const first = mode === "single";
  return (
    <article className={styles.card}>
      <div className={styles.title}>
        <span>{first ? "A" : "B"}</span>
        <h3>{first ? "PubChem outage" : "Two publishers offline"}</h3>
      </div>
      <p>
        {first
          ? "PubChem returns a simulated 503. CIAAW and NIST are live."
          : "PubChem and CIAAW return simulated 503s. NIST is live."}
      </p>
      {test ? (
        <>
          <div className={styles.strip}>
            <b>Question 1 · Symbol</b>
            <span>
              {test.lookup.elapsed === null
                ? "Checking…"
                : test.lookup.elapsed + " ms"}
            </span>
          </div>
          <Trace row={test.lookup} mode={mode} />
          <p lang="hi">
            {copper[0].question}
            {test.symbol && <strong>{copper[0].answer}</strong>}
          </p>
          <div className={styles.strip}>
            <b>Follow-up · Atomic number</b>
            <span>
              {test.followUpMs === null
                ? test.number
                  ? "Time not recorded"
                  : test.complete
                  ? "Skipped"
                  : "Pending"
                : test.followUpMs + " ms"}
            </span>
          </div>
          <p lang="hi">
            {copper[1].question}
            {test.number && <strong>{copper[1].answer}</strong>}
          </p>
          <p>
            {!test.complete
              ? "Running the check…"
              : test.number && test.lookup.cacheHits > 0
                ? "Verified from cache · No new publisher request"
                : "Check incomplete. Review the source results before retrying."}
          </p>
        </>
      ) : (
        <div className={styles.outcome}>Ready for a check</div>
      )}
    </article>
  );
}
function RecoveryPanel({ test }: { test?: Recovery }) {
  const retry = test?.retry;
  const recovered =
    test?.withheld &&
    retry?.complete &&
    retry.symbol &&
    retry.number &&
    retry.lookup.accepted &&
    retry.lookup.cacheHits > 0;
  const status = !test
    ? "Ready"
    : !test.complete
      ? retry
        ? "Checking live sources…"
        : test.withheld
          ? "Waiting to recheck…"
          : "Testing outage…"
      : recovered
        ? "Recovery verified"
        : retry && !retry.lookup.accepted
          ? "Still unavailable"
          : "Check incomplete";
  return (
    <section className={styles.recovery} aria-label="Three-source recovery">
      <div className={styles.top}>
        <h3>All three sources offline</h3>
        <span
          role="status"
          className={
            recovered
              ? styles.good
              : test?.complete
                ? styles.bad
                : styles.pending
          }
        >
          {status}
        </span>
      </div>
      <p>
        Simulate a 503 from each publisher. After the safe response, restore
        live access and check the same question once more.
      </p>
      {test && (
        <div className={styles.pair}>
          <article className={styles.card}>
            <div className={styles.strip}>
              <b>1 · Simulated outage</b>
              <span>
                {test.outage.elapsed === null
                  ? "Checking…"
                  : test.outage.elapsed + " ms"}
              </span>
            </div>
            <Trace mode="outage" row={test.outage} />
            {test.withheld && (
              <div className={styles.warning}>
                <p lang="hi">
                  {copper[0].question}
                  <strong>{outageMessage.hi}</strong>
                </p>
                <p>Answer and citation withheld. No failed table cached.</p>
              </div>
            )}
          </article>
          <article className={styles.card}>
            <div className={styles.strip}>
              <b>2 · Automatic live recheck</b>
              <span>
                {retry?.lookup.elapsed != null
                  ? retry.lookup.elapsed + " ms"
                  : retry
                    ? "Checking…"
                    : test.complete
                      ? "Skipped"
                      : "Pending"}
              </span>
            </div>
            {retry ? (
              <>
                <Trace row={retry.lookup} />
                {retry.symbol && (
                  <p lang="hi">
                    {copper[0].question}
                    <strong>{copper[0].answer}</strong>
                  </p>
                )}
                {retry.number && (
                  <>
                    <div className={styles.strip}>
                      <b>Follow-up · Atomic number</b>
                      <span>{retry.followUpMs === null ? "Time not recorded" : retry.followUpMs + " ms"}</span>
                    </div>
                    <p lang="hi">
                      {copper[1].question}
                      <strong>{copper[1].answer}</strong>
                    </p>
                  </>
                )}
                {recovered && (
                  <p>Verified from cache · No new publisher request</p>
                )}
                {retry.complete && !retry.symbol && (
                  <div className={styles.warning}>
                    <p lang="hi">{stillUnavailable.hi}</p>
                    <p>Automatic checks stopped. No verified answer to show.</p>
                  </div>
                )}
              </>
            ) : (
              <p>
                {test.complete
                  ? "Could not verify the safe response."
                  : "Waiting for the outage check and retry delay."}
              </p>
            )}
          </article>
        </div>
      )}
    </section>
  );
}

function checksRunning(drills?: SourceReport["drills"]) {
  return (
    !!drills &&
    !(
      drills.single.complete &&
      drills.double.complete &&
      drills.recovery.complete
    )
  );
}

export function StudySources({ replayRequest }: { replayRequest: number }) {
  const [data, setData] = useState<SourceReport>();
  const [message, setMessage] = useState("");
  const [stamp, setStamp] = useState("");
  const [busy, setBusy] = useState(false);
  const [auto, setAuto] = useState(true);
  const [request, setRequest] = useState({ run: false });
  const active = useRef(false);
  useEffect(() => {
    let stopped = false,
      timer: number | undefined;
    const controller = new AbortController();
    async function read(run = false) {
      if (stopped || active.current) return;
      active.current = true;
      window.clearTimeout(timer);
      setBusy(true);
      let delay = 15000;
      try {
        const { requestId, serverTime, ...payload } = await call(
          run ? "runStudyChecks" : "studySources",
          { signal: controller.signal },
        );
        if (stopped) return;
        const next = studySources.parse(payload);
        setData(next);
        setStamp(time(new Date().toISOString()));
        setMessage("");
        if (checksRunning(next.drills)) delay = 750;
        else if (next.recent.some((r) => r.elapsed === null)) delay = 1000;
        else if (next.cooldown) delay = Math.min(15000, next.cooldown + 100);
      } catch (error) {
        if (stopped) return;
        const code = (error as { code?: string }).code;
        setData(undefined);
        setMessage(
          code === "FRESH_MFA_REQUIRED"
            ? "Verify your administrator code in Staff access, then run the checks again."
            : "Could not refresh the report. Check your sign-in and connection.",
        );
        if (
          code === "UNAUTHENTICATED" ||
          code === "FORBIDDEN" ||
          code === "FRESH_MFA_REQUIRED"
        )
          return;
      } finally {
        if (!stopped) {
          active.current = false;
          setBusy(false);
        }
      }
      if (!stopped && auto && !document.hidden)
        timer = window.setTimeout(() => read(), delay);
    }
    const visibility = () => {
      if (document.hidden) window.clearTimeout(timer);
      else if (auto) void read();
    };
    document.addEventListener("visibilitychange", visibility);
    void read(request.run);
    return () => {
      stopped = true;
      active.current = false;
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [request, auto]);
  const ready = data?.state === "ready",
    recent = data?.recent ?? [],
    drills = data?.drills;
  const running = checksRunning(drills);
  return (
    <section aria-label="Study Room sources" className={styles.panel}>
      <div className={styles.top}>
        <div>
          <small>STUDY ROOM · CHEMISTRY</small>
          <h1>Live publisher requests</h1>
        </div>
        <div className={styles.tools}>
          <a
            href="/#recovery-replays"
            target="_blank"
            rel="noopener noreferrer"
          >
            Open guided replay ↗
          </a>
          <SavedWalkthrough />
          <button
            className="soft"
            onClick={() => {
              setRequest({ run: false });
              setAuto(!auto);
            }}
          >
            {auto ? "Pause updates" : "Resume updates"}
          </button>
          <button
            className="soft"
            disabled={busy}
            onClick={() => setRequest({ run: false })}
          >
            Refresh now
          </button>
        </div>
      </div>
      <div role="status">
        {message ||
          (data
            ? states[data.state] ||
              (auto ? "Live" : "Updates paused") + " · Last checked " + stamp
            : "Connecting to the Study Room…")}
      </div>
      {ready && (
        <>
          <div className={styles.totals}>
            <div>
              Table lookups<b>{recent.length}</b>
            </div>
            <div>
              PubChem retries
              <b>
                {recent.reduce(
                  (sum, r) =>
                    sum +
                    Math.max(
                      0,
                      r.attempts.filter((a) => a.source === "PubChem").length -
                        1,
                    ),
                  0,
                )}
              </b>
            </div>
            <div>
              Fallbacks verified
              <b>
                {
                  recent.filter((r) => r.accepted && r.accepted !== "PubChem")
                    .length
                }
              </b>
            </div>
            <div>
              Cache hits<b>{recent.reduce((sum, r) => sum + r.cacheHits, 0)}</b>
            </div>
          </div>
          <h2>Family portal activity</h2>
          <p>
            Last 12 table lookups in this process. Shared downloads count once.
            Student questions, answers and identities stay private.
          </p>
          {recent.length === 0 ? (
            <div className={styles.empty}>
              Waiting for a periodic table lookup in the Study Room.
            </div>
          ) : (
            recent.map((r, i) => (
              <details
                className={styles.log}
                key={r.started}
                open={i === 0 ? true : undefined}
              >
                <summary>
                  {time(r.started)} ·{" "}
                  {r.accepted ??
                    (r.elapsed === null ? "Checking" : "Unavailable")}{" "}
                  · {r.elapsed === null ? "In progress" : r.elapsed + " ms"} ·{" "}
                  {r.cacheHits} cache hits
                </summary>
                <Trace row={r} />
              </details>
            ))
          )}
        </>
      )}
      <RecoveryTour
        key={replayRequest}
        staff
        autoplay={replayRequest > 0}
        runs={recoveryRuns}
        test={drills?.recovery}
        disabled={!ready || busy || running || !!data?.cooldown}
        onStart={() => {
          setData((current) => current && { ...current, drills: null });
          setAuto(true);
          setRequest({ run: true });
        }}
        unavailable={!ready || !!message}
      />
      {ready && (
        <section aria-label="Publisher diagnostics" className={styles.panel}>
          <h2>Test trusted fallbacks</h2>
          <p>
            Each check asks the same copper question and follow-up using a
            separate cache. Simulated outages affect only these checks. Times
            start at the first lookup.{" "}
            {data.cooldown > 0 &&
              !running &&
              "Checks can run once every 30 seconds."}
          </p>
          <RecoveryPanel test={drills?.recovery} />
          <div className={styles.pair}>
            <Drill mode="single" test={drills?.single} />
            <Drill mode="double" test={drills?.double} />
          </div>
        </section>
      )}
    </section>
  );
}
