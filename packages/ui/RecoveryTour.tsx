import React, { useEffect, useState } from "react";
import {
  copper,
  tableLinks,
  type Recovery,
  type Lookup,
} from "../contracts/studySources";
import {
  outageMessage,
  stillUnavailable,
  recheckDelayMs,
} from "../contracts/studyRecovery";
import {
  recordedStaffCheck,
  recordedClassroom,
  recordedDelay,
} from "./recordedRecovery";
import s from "./recoveryTour.module.css";

type SavedRun = { origin: string; test: Recovery };
type View =
  | { mode: "recorded" | "live" }
  | { mode: "last"; test: Recovery }
  | { mode: "saved"; run: SavedRun; paired?: boolean };

type Props = {
  hi?: boolean;
  staff?: boolean;
  autoplay?: boolean;
  runs?: readonly SavedRun[];
  test?: Recovery | null;
  disabled: boolean;
  unavailable: boolean;
  onStart: () => void;
};

function verified(test?: Recovery | null) {
  const retry = test?.retry;
  const table = retry?.lookup;
  return !!(
    test?.withheld &&
    retry?.symbol &&
    table?.accepted &&
    table.retrieved &&
    table.attempts.some(
      (a) => a.source === table.accepted && a.validated && a.status === 200,
    )
  );
}
function finished(test?: Recovery | null) {
  return !!(
    test?.complete &&
    verified(test) &&
    test.retry?.complete &&
    test.retry.number &&
    test.retry.lookup.cacheHits
  );
}
function Trace({
  row,
  hi,
  label,
}: {
  row: Lookup;
  hi: boolean;
  label: string;
}) {
  return (
    <ol className={s.trace}>
      {row.attempts.map((a, i) => (
        <li key={i}>
          <span>+{a.at} ms</span>
          <b>
            {a.source}
            {i > 0 && a.source === "PubChem"
              ? (hi ? " · फिर से " : " · Retry ") + i
              : ""}
          </b>
          <span
            className={
              a.validated ? s.ok : a.status === "waiting" ? s.neutral : s.warn
            }
          >
            {label} ·{" "}
            {a.status === 200 && !a.validated
              ? hi
                ? "अमान्य"
                : "rejected"
              : a.status}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function RecoveryTour({
  hi = false,
  staff = false,
  autoplay = false,
  runs,
  test,
  disabled,
  unavailable,
  onStart,
}: Props) {
  const tr = (en: string, hindi: string) => (hi ? hindi : en);
  const pair =
    staff && runs?.length === 2 && runs.every((r) => finished(r.test))
      ? runs
      : undefined;
  const [view, setView] = useState<View>(() =>
    autoplay && pair
      ? { mode: "saved", run: pair[0], paired: true }
      : { mode: "recorded" },
  );
  const { mode } = view;
  const saved = view.mode === "saved" ? view.run : undefined;
  const paired = view.mode === "saved" && view.paired;
  const nextRun = paired && pair && saved === pair[0] ? pair[1] : undefined;
  const playback = React.useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const [playing, play] = useState(() => !!(autoplay && pair));
  const [waiting, setWaiting] = useState("");
  const [revealed, reveal] = useState("");
  const live = mode === "live";
  const demo = live
    ? test
    : view.mode === "last"
      ? view.test
      : (saved?.test ?? recordedClassroom);
  const hasAnswer = verified(demo);
  const success = finished(demo);
  const id = demo?.outage.started;
  const following = !!(id && revealed === id);
  const stage = live
    ? !demo?.withheld
      ? 0
      : !demo.retry && waiting !== id
        ? 1
        : !hasAnswer
          ? 2
          : success && following
            ? 4
            : 3
    : step;
  const issue = live && (unavailable || (!!demo?.complete && !success));
  const first = mode === "recorded" && stage === 0 ? recordedStaffCheck : demo;
  const row = stage <= 1 ? first?.outage : demo?.retry?.lookup;
  const publisher = hasAnswer ? demo?.retry?.lookup.accepted : null;
  const captured = mode === "recorded";
  // Use each capture's own gap, excluding the initial outage duration.
  const measuredDelay =
    saved && demo?.retry && demo.outage.elapsed != null
      ? Date.parse(demo.retry.lookup.started) -
        Date.parse(demo.outage.started) -
        demo.outage.elapsed
      : captured
        ? recordedDelay
        : recheckDelayMs;
  const labels = hi
    ? ["स्रोत जाँच", "सुरक्षित जवाब", "दोबारा जाँच", "सही जवाब", "अगला सवाल"]
    : [
        "Source check",
        "Safe response",
        "Automatic retry",
        "Verified answer",
        "Follow-up",
      ];
  const titles = [
    tr("What if all three sources fail?", "अगर तीनों स्रोत उपलब्ध न हों तो?"),
    tr(
      "The question stays. The answer waits.",
      "सवाल सुरक्षित है। जवाब के लिए जाँच ज़रूरी है।",
    ),
    tr("One automatic recheck", "एक बार अपने आप दोबारा जाँच"),
    tr("Copper’s chemical symbol", "ताँबे का रासायनिक प्रतीक"),
    tr("Which element does “इसका” mean?", "“इसका” किस तत्व के लिए है?"),
  ];
  // Show the scheduled retry while the server waits, even when a fast
  // publisher response completes between two progress polls.
  const scheduled = live && demo?.withheld && !demo.retry && !demo.complete;
  useEffect(() => {
    if (!scheduled || !id) return;
    const timer = window.setTimeout(() => setWaiting(id), recheckDelayMs / 2);
    return () => window.clearTimeout(timer);
  }, [scheduled, id]);
  useEffect(() => {
    if (!live || !success || !id) return;
    // Let readers see the first verified answer before the cached follow-up.
    const timer = window.setTimeout(() => reveal(id), 3500);
    return () => window.clearTimeout(timer);
  }, [live, success, id]);
  // The dashboard can finish loading after the saved runs. Keep the current
  // step visible during guided playback without waiting for the monitor.
  useEffect(() => {
    if (!paired || !playing) return;
    playback.current?.scrollIntoView({ block: "start" });
  }, [paired, playing, view, stage, unavailable]);
  useEffect(() => {
    if (!playing) return;
    const pause = () => {
      if (document.hidden) play(false);
    };
    const duration = [
      4500,
      measuredDelay,
      Math.max(2500, Math.min(10000, demo?.retry?.lookup.elapsed ?? 0)),
      4500,
      6000,
    ][step];
    const timer = window.setTimeout(() => {
      if (step === 4) {
        if (nextRun) {
          setView({ mode: "saved", run: nextRun, paired: true });
          setStep(0);
        } else play(false);
        return;
      }
      setStep(step + 1);
      if (step === 3 && !nextRun) play(false);
    }, duration);
    document.addEventListener("visibilitychange", pause);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", pause);
    };
  }, [
    playing,
    step,
    measuredDelay,
    demo?.retry?.lookup.elapsed,
    nextRun,
    view,
  ]);
  function move(n: number) {
    play(false);
    if (paired && saved) setView({ mode: "saved", run: saved });
    setStep(n);
  }
  function select(next: View) {
    play(false);
    setView(next);
    setStep(0);
  }
  const runLabel = staff
    ? "Run all three checks"
    : tr("Run live demo", "लाइव डेमो चलाओ");
  return (
    <section
      className={s.tour}
      aria-label={tr("Recovery walkthrough", "स्रोत जाँच का अभ्यास")}
    >
      <div className={s.header}>
        <div>
          <span className={s.overline}>
            {tr("Class 8 · Hindi · Chemistry", "कक्षा 8 · हिन्दी · रसायन विज्ञान")}
          </span>
          <h2>{tr("Automatic recovery", "अपने आप दोबारा जाँच")}</h2>
        </div>
        <button
          type="button"
          className={s.primary}
          disabled={disabled}
          onClick={() => {
            reveal("");
            select({ mode: "live" });
            onStart();
          }}
        >
          {test && !test.complete ? tr("Checking…", "जाँच जारी है…") : runLabel}
        </button>
      </div>
      <p className={s.help}>
        {staff
          ? "Choose a saved run to replay it, or run all three checks for fresh results. The first outage is simulated in each run."
          : tr(
              "This fixed demo simulates five failed requests, then checks real sources once. Your own questions stay separate.",
              "इस डेमो में पाँच अनुरोध जानबूझकर विफल होते हैं। फिर असली स्रोतों की एक बार जाँच होती है। तुम्हारे सवाल अलग रहते हैं।",
            )}
      </p>
      {staff && runs && (
        <div className={s.runs} role="group" aria-label="Saved recovery runs">
          <strong>Saved live runs</strong>
          {runs
            .filter((run) => finished(run.test))
            .map((run) => {
              const lookup = run.test.retry!.lookup;
              const source = lookup.accepted;
              const route =
                lookup.attempts.length === 1 ? "direct" : "fallback";
              return (
                <button
                  key={run.test.outage.started}
                  type="button"
                  aria-pressed={saved === run}
                  onClick={() => select({ mode: "saved", run })}
                >
                  <span>
                    {source} {route}
                  </span>
                  <b>{lookup.elapsed} ms</b>
                  <small>
                    {run.origin} ·{" "}
                    {new Date(run.test.outage.started).toLocaleString("en-GB", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZone: "Asia/Kolkata",
                    })}{" "}
                    IST
                  </small>
                </button>
              );
            })}
        </div>
      )}
      <div className={s.actions} ref={playback}>
        <strong aria-live="polite">
          {saved
            ? "Replay · " + publisher + " · " + saved.origin
            : live
              ? tr("Live demo", "लाइव डेमो")
              : mode === "last"
                ? tr("Replay · last check", "पिछली जाँच की रिकॉर्डिंग")
                : tr("Recorded example", "रिकॉर्ड किया हुआ उदाहरण")}
        </strong>
        {pair && !live && (
          <button
            type="button"
            className={s.primary}
            onClick={() => {
              setView({ mode: "saved", run: pair[0], paired: true });
              setStep(0);
              play(true);
            }}
          >
            {paired && playing ? "Restart both runs" : "Play both runs"}
          </button>
        )}
        {!captured && (
          <button type="button" onClick={() => select({ mode: "recorded" })}>
            {tr("Recorded example", "रिकॉर्ड किया हुआ उदाहरण")}
          </button>
        )}
        {finished(test) && test && mode !== "last" && (
          <button type="button" onClick={() => select({ mode: "last", test })}>
            {tr("Replay this run", "यह जाँच फिर देखो")}
          </button>
        )}
        {!live && test && !test.complete && (
          <button type="button" onClick={() => select({ mode: "live" })}>
            {tr("Watch live", "लाइव देखो")}
          </button>
        )}
        {!live && (
          <button
            type="button"
            onClick={() => {
              if (!playing && step === 4 && !nextRun) setStep(0);
              play(!playing);
            }}
          >
            {playing
              ? tr("Pause replay", "रोकें")
              : step === 4 && !nextRun
                ? tr("Play again", "फिर चलाओ")
                : tr("Play replay", "रिकॉर्डिंग चलाओ")}
          </button>
        )}
      </div>
      <div className={s.steps}>
        {labels.map((label, i) => (
          <button
            key={i}
            type="button"
            aria-current={stage === i ? "step" : undefined}
            disabled={live}
            onClick={() => move(i)}
          >
            <span>0{i + 1}</span>
            {label}
          </button>
        ))}
      </div>
      <div className={s.scene}>
        <div className={s.answer} aria-live="polite">
          <small>
            {stage === 0
              ? tr("Source dashboard", "स्रोतों की जाँच")
              : tr("Study Room", "पढ़ाई कक्ष")}{" "}
            · {stage + 1}/5
          </small>
          <h3>{titles[stage]}</h3>
          {issue ? (
            <p className={s.notice}>
              {unavailable
                ? tr(
                    "The live check is unavailable. Try again later.",
                    "लाइव जाँच उपलब्ध नहीं है। बाद में कोशिश करो।",
                  )
                : !hasAnswer
                  ? stillUnavailable[hi ? "hi" : "en"]
                  : tr(
                      "The follow-up could not be verified.",
                      "अगले सवाल की पुष्टि नहीं हुई।",
                    )}
            </p>
          ) : (
            <>
              <div className={s.dialog} lang="hi">
                <div>{copper[0].question}</div>
                {stage >= 3 && hasAnswer && <b>{copper[0].answer}</b>}
                {stage === 4 && success && (
                  <>
                    <div>{copper[1].question}</div>
                    <b>{copper[1].answer}</b>
                  </>
                )}
              </div>
              {stage === 0 && (
                <p>
                  {saved
                    ? "Five simulated requests failed in this run. PubChem was tried three times, followed by CIAAW and NIST."
                    : captured
                      ? tr(
                          "The recorded staff check simulated three failures at PubChem, then one each at CIAAW and NIST.",
                          "रिकॉर्ड में PubChem के तीन और CIAAW व NIST के एक-एक अनुरोध विफल हुए।",
                        )
                      : tr(
                          "Trying PubChem and two trusted fallback sources in isolation.",
                          "अलग से PubChem और दो अन्य भरोसेमंद स्रोतों की जाँच हो रही है।",
                        )}
                </p>
              )}
              {stage === 1 && (
                <p className={s.notice} lang="hi">
                  {outageMessage.hi}
                </p>
              )}
              {stage === 2 && (
                <>
                  <strong className={s.metric}>
                    {(measuredDelay / 1000).toLocaleString("en-IN", {
                      maximumFractionDigits: 3,
                    })}{" "}
                    s
                  </strong>
                  <p>
                    {saved
                      ? "Observed wait after the outage. The configured delay is 6.5 seconds."
                      : captured
                        ? tr(
                            "Observed delay before the same question was checked again.",
                            "दोबारा जाँच शुरू होने तक का समय।",
                          )
                        : tr(
                            "Configured wait before one automatic recheck. No second submission needed.",
                            "एक बार फिर जाँच करने से पहले का तय समय। सवाल फिर भेजने की ज़रूरत नहीं है।",
                          )}
                  </p>
                </>
              )}
              {stage >= 3 && publisher && (
                <a
                  href={tableLinks[publisher]}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {publisher} ·{" "}
                  {tr("View verified table", "सत्यापित तालिका देखो")} ↗
                </a>
              )}
              {stage === 4 && success && (
                <p>
                  {tr(
                    "The follow-up reused the verified table without another download.",
                    "अगले सवाल के लिए उसी सत्यापित तालिका का इस्तेमाल हुआ।",
                  )}
                  {saved &&
                    demo?.retry?.followUpMs != null &&
                    " Follow-up time was " + demo.retry.followUpMs + " ms."}
                </p>
              )}
            </>
          )}
        </div>
        <div className={s.evidence}>
          <div className={s.bar}>
            <b>
              {stage <= 1
                ? tr("Simulated failures", "अभ्यास के अनुरोध")
                : live
                  ? tr("Live publisher requests", "लाइव अनुरोध")
                  : tr("Recorded publisher requests", "रिकॉर्ड किए गए अनुरोध")}
            </b>
            {row?.elapsed != null && <span>{row.elapsed} ms</span>}
          </div>
          {row ? (
            <Trace
              row={row}
              hi={hi}
              label={
                stage <= 1
                  ? tr("Simulated", "अभ्यास")
                  : live
                    ? tr("Live", "लाइव")
                    : tr("Recorded", "रिकॉर्डिंग")
              }
            />
          ) : (
            <p>
              {unavailable
                ? tr("No current data", "जानकारी उपलब्ध नहीं है")
                : scheduled
                  ? tr(
                      "Waiting for the automatic recheck…",
                      "अपने आप दोबारा जाँच शुरू होने वाली है…",
                    )
                  : tr("Waiting for checks…", "जाँच शुरू हो रही है…")}
            </p>
          )}
          {stage <= 1 && first?.withheld && (
            <p>
              {tr(
                "No verified table. No answer or citation issued.",
                "पुष्टि नहीं हुई, इसलिए जवाब या स्रोत का लिंक नहीं दिया गया।",
              )}
            </p>
          )}
          {stage === 4 && success && (
            <div className={s.bar}>
              <b>{tr("1 cache hit", "कैश का एक बार उपयोग")}</b>
              <span>{tr("0 new requests", "0 नए अनुरोध")}</span>
            </div>
          )}
        </div>
      </div>
      {!live && (
        <div className={s.foot}>
          <button type="button" disabled={!step} onClick={() => move(step - 1)}>
            ← {tr("Back", "पीछे")}
          </button>
          <span>
            {tr(
              "Replay uses no publisher requests.",
              "रिकॉर्डिंग के लिए कोई नया अनुरोध नहीं भेजा जाता।",
            )}
          </span>
          <button
            type="button"
            disabled={step === 4}
            onClick={() => move(step + 1)}
          >
            {tr("Next", "आगे")} →
          </button>
        </div>
      )}
    </section>
  );
}
