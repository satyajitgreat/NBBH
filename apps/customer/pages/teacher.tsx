import Head from "next/head";
import { useEffect, useRef, useState } from "react";
import { BookshopMark } from "../Bookshop";
import {
  aiExamples,
  modelNames,
  isGenerative,
  curious,
  references,
  type Context,
  type FactCheck,
  type OnlineSource,
  localModel,
  level,
  starters,
  type Language,
  type Question,
  type Reply,
  type StudyMode,
  type Reference,
} from "../study/types";
import { screen } from "../study/screen";
import {
  outageMessage,
  recheckDelayMs,
  stillUnavailable,
} from "../../../packages/contracts/studyRecovery";
import { MathsCoach, ConceptCoach } from "../study/Coach";
import { Telescope } from "../study/Telescope";
import s from "../study/teacher.module.css";

type Mode = StudyMode;
type Answer = Extract<Reply, { lesson: unknown }> & {
  question: string;
  turn: number;
  guided: boolean;
  earlier?: {
    question: string;
    subject?: string;
    explanation?: string;
    topic?: string;
    context?: Context;
  };
};
type Notice = Exclude<Reply, { lesson: unknown }>["source"] | "network";
const icons = {
  replay: "M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5m2 0 6 4-6 4Z",
  bend: "M5 5v8c0 2 1 3 3 3h11m-4-5 5 5-5 5",
  arrow: "M5 12h14m-6-6 6 6-6 6",
  send: "M12 20V4m-7 7 7-7 7 7",
  book: "M12 6Q7 3 2 5v13q5-2 10 1 5-3 10-1V5Q17 3 12 6v13",
  hint: "M9 17c0-3-4-4-4-8a7 7 0 1 1 14 0c0 4-4 5-4 8zm1 4h4",
  quiz: "M9 5H5v16h14V5h-4M9 3h6v4H9zm0 11 2 2 5-5",
  plus: "M4 12h16M12 4v16",
  science: "M9 3h6m-5 0v7L4 19q-1 2 2 2h12q3 0 2-2l-6-9V3M7 15h10",
  maths: "M4 7h7M7.5 3.5v7M15 7h6M4.5 14l6 6m-6 0 6-6M15 15h6m-6 4h6",
  world:
    "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM2 12h20M12 2q-9 10 0 20 9-10 0-20",
  shield: "M12 2 4 5v6q0 7 8 11 8-4 8-11V5Z M9 12l2 2 4-5",
};
function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[name]} />
    </svg>
  );
}

function StudySource({ id, hi }: { id: Reference; hi: boolean }) {
  const [label, href] = references[id];
  return (
    <small className={s.caution}>
      {hi ? "स्रोत" : "Source"} ·{" "}
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        style={{ textDecoration: "underline" }}
      >
        {label}
      </a>
    </small>
  );
}

function SourceLink({ source, hi }: { source: OnlineSource; hi: boolean }) {
  return (
    <small className={s.caution}>
      {source.alternate && (
        <>
          {hi
            ? "PubChem उपलब्ध नहीं था। जाँच के लिए इस स्रोत का इस्तेमाल किया गया।"
            : "PubChem was unavailable. We checked this source instead."}
          <br />
        </>
      )}
      <a href={source.url} rel="noopener noreferrer" target="_blank">
        {source.title}
      </a>
      <br />
      {hi ? "स्रोत से लिया गया" : "Retrieved"}{" "}
      <time dateTime={source.retrievedAt}>
        {new Date(source.retrievedAt).toLocaleString(hi ? "hi-IN" : "en-IN", {
          dateStyle: "medium",
          timeStyle: "short",
          timeZone: "Asia/Kolkata",
        })}{" "}
        IST
      </time>
    </small>
  );
}

function Explanation({
  text,
  check,
  hi,
}: {
  text: string;
  check?: FactCheck;
  hi: boolean;
}) {
  if (!check) return <p>{text}</p>;
  if (check.status === "passage")
    return (
      <section
        className={s.evidence}
        aria-label={hi ? "पाठ्यपुस्तक से मिलान" : "Textbook comparison"}
      >
        <p>{text}</p>
        <div>
          <strong>
            {hi
              ? "एआई को इस पाठ में मिलता-जुलता तथ्य मिला"
              : "AI found supporting text online"}
          </strong>
          <blockquote lang="en" className={s.excerpt}>
            {check.excerpt}
          </blockquote>
          <SourceLink source={check.source} hi={hi} />
          <small className={s.caution}>
            {hi
              ? "एआई से मिलान में गलती हो सकती है। मूल अंग्रेज़ी पाठ शिक्षक के साथ पढ़ो।"
              : "AI can misread a passage. Compare the answer with the original text and ask a teacher."}
          </small>
        </div>
      </section>
    );
  if (check.status === "unverified")
    return (
      <>
        <div className={s.unverified}>
          {hi
            ? "इस एआई जवाब की पुष्टि हमारे स्रोतों से नहीं हुई है। शिक्षक से जाँच लो।"
            : "We couldn’t confirm this AI answer from our sources. Check it with a teacher."}
        </div>
        <p>{text}</p>
      </>
    );
  const groups: { reference: Reference; text: string }[] = [];
  for (const claim of check.claims) {
    const prior = groups.at(-1);
    if (prior?.reference === claim.reference) prior.text += " " + claim.text;
    else groups.push({ ...claim });
  }
  return (
    <section
      className={s.evidence}
      aria-label={hi ? "तथ्यों की जाँच" : "Fact check"}
    >
      <strong>
        <Icon name="shield" />
        {hi
          ? "इन तथ्यों का मिलान हमारे अध्ययन स्रोतों से हुआ है"
          : "Facts checked against our study sources"}
      </strong>
      {groups.map(({ reference, text }, i) => (
        <div key={i}>
          <p>{text}</p>
          <StudySource id={reference} hi={hi} />
        </div>
      ))}
    </section>
  );
}

export function getServerSideProps() {
  const model = process.env.NBBH_TUTOR_MODEL ?? "";
  return {
    props: {
      live: process.env.NBBH_STUDY_LIVE !== "off",
      modelEnabled: Boolean(process.env.NBBH_TUTOR_MODEL),
      generative: isGenerative(model) ? modelNames[model] : "",
      retrieval: process.env.NBBH_TUTOR_MODEL === localModel,
    },
  };
}

export default function Teacher({
  modelEnabled,
  live,
  retrieval,
  generative,
}: {
  modelEnabled: boolean;
  live: boolean;
  retrieval: boolean;
  generative: string;
}) {
  const [lang, language] = useState<Language>("en");
  const [grade, choose] = useState(5);
  const [draft, type] = useState("");
  const [mode, select] = useState<Mode>("explain");
  const [answer, show] = useState<Answer>();
  const [notice, warn] = useState<Notice>();
  const [busy, wait] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [expanded, reveal] = useState(true);
  const [attempt, guess] = useState<number>();
  const [practice, practiceNow] = useState(false);
  const [more, showMore] = useState(false);
  const [follow, link] = useState(true);
  const turn = useRef(0);
  const pending = useRef<AbortController | null>(null);
  const recheck = useRef<number | undefined>(undefined);
  const [recovery, setRecovery] = useState<
    "waiting" | "checking" | "failed" | "recovered"
  >();
  const field = useRef<HTMLTextAreaElement>(null);
  const result = useRef<HTMLHeadingElement>(null);
  const hi = lang === "hi";
  const tr = (en: string, hindi: string) => (hi ? hindi : en);
  const band = level(grade);
  const topics = starters[band];
  const guidedAI = answer?.source === "generated" && answer.mode === "coach";
  const continuing = guidedAI && follow && mode === "coach";
  const controls = [
    ["explain", "book", tr("Explain", "समझाओ")],
    ["coach", "bend", tr("Guide me", "साथ सीखें")],
    ["hint", "hint", tr("Hint first", "पहले संकेत")],
    ["quiz", "quiz", tr("Quiz me", "अभ्यास")],
  ] as const;
  const subjects = [
    tr("Science", "विज्ञान"),
    tr("Maths", "गणित"),
    band === 0
      ? tr("Grammar", "व्याकरण")
      : band === 3
        ? tr("Economics", "अर्थशास्त्र")
        : tr("Our world", "हमारी दुनिया"),
  ];
  const messages: Record<Notice, string> = {
    privacy: tr(
      "Take out names, contact details, codes and links. You only need the schoolwork question.",
      "नाम, फ़ोन, कोड और लिंक हटा दो। केवल पढ़ाई का सवाल लिखो।",
    ),
    safety: tr(
      "I can’t help with that request. Ask a trusted adult for help. We can explore a safe school topic together.",
      "मैं इसमें मदद नहीं कर सकता। किसी भरोसेमंद बड़े से बात करो। हम पढ़ाई का कोई सुरक्षित विषय चुन सकते हैं।",
    ),
    support: tr(
      "Your safety matters. Please talk to a trusted adult, teacher or caregiver now. If you’re in immediate danger, get to a safe place and contact local emergency services.",
      "तुम्हारी सुरक्षा ज़रूरी है। अभी किसी भरोसेमंद बड़े या शिक्षक से बात करो। अगर अभी खतरा है तो सुरक्षित जगह पर जाओ और स्थानीय आपात सेवा से मदद लो।",
    ),
    unconfirmed: tr(
      "I couldn’t confirm this fact online. Try naming one country or element, or check again later.",
      "ऑनलाइन स्रोत से इस तथ्य की पुष्टि नहीं हो सकी। एक देश या तत्व का नाम लिखो या थोड़ी देर बाद फिर कोशिश करो।",
    ),
    unknown: tr(
      "I don’t have a reliable answer to that yet. Try a topic below or write the calculation with numbers and symbols.",
      "अभी मेरे पास इसका पक्का जवाब नहीं है। नीचे से कोई विषय चुनो या अंकों और चिह्नों में गणित का सवाल लिखो।",
    ),
    unavailable: tr(
      "The AI teacher couldn’t answer just now. The lesson library and maths solver are still available.",
      "अभी एआई शिक्षक जवाब नहीं दे पाया। नीचे के पाठ और गणित के सवाल अभी भी काम करेंगे।",
    ),
    busy: tr(
      "The study room is busy. Please try again in a minute.",
      "अभी कई सवाल आ रहे हैं। एक मिनट बाद फिर कोशिश करो।",
    ),
    network: tr(
      "The answer didn’t arrive. Your question is still here. Please try again.",
      "जवाब नहीं पहुँचा। तुम्हारा सवाल यहीं है। फिर कोशिश करो।",
    ),
  };
  function resetRecovery() {
    window.clearTimeout(recheck.current);
    recheck.current = undefined;
    setRecovery(undefined);
  }
  function cancel() {
    resetRecovery();
    pending.current?.abort();
    pending.current = null;
    wait(false);
    field.current?.focus();
  }
  useEffect(() => {
    if (!busy || !generative) return;
    const start = Date.now();
    const tick = window.setInterval(
      () => setElapsed(Math.floor((Date.now() - start) / 1000)),
      1000,
    );
    return () => window.clearInterval(tick);
  }, [busy, generative]);
  function clear() {
    resetRecovery();
    pending.current?.abort();
    pending.current = null;
    type("");
    show(undefined);
    warn(undefined);
    wait(false);
    guess(undefined);
    practiceNow(false);
    showMore(false);
    link(true);
  }
  useEffect(() => {
    try {
      if (localStorage.getItem("nbbh:language") === "hi") language("hi");
    } catch {}
    // Allow bookmarked class and language settings, never question text in URLs.
    const params = new URLSearchParams(window.location.search);
    const startGrade = Number(params.get("class"));
    if (Number.isInteger(startGrade) && startGrade >= 1 && startGrade <= 12)
      choose(startGrade);
    const initial = params.get("lang");
    if (initial === "hi" || initial === "en") language(initial);
    window.addEventListener("pagehide", clear);
    return () => {
      window.removeEventListener("pagehide", clear);
      window.clearTimeout(recheck.current);
      recheck.current = undefined;
      pending.current?.abort();
      pending.current = null;
    };
  }, []);
  useEffect(() => {
    if (answer) result.current?.focus();
  }, [answer]);
  async function ask(
    value: string,
    asFollow = false,
    gradeNow = grade,
    languageNow = lang,
    how = mode,
    replay = false,
    fromLibrary = false,
    automatic = false,
  ) {
    const question = value.trim();
    if (pending.current) return;
    resetRecovery();
    if (!question) return;
    if (
      (question.length < 2 && !(continuing && asFollow && how === "coach")) ||
      question.length > 360
    ) {
      warn("unknown");
      return;
    }
    const issue = screen(question);
    if (issue) {
      type("");
      warn(issue);
      return;
    }
    const req: Question = { question, grade: gradeNow, lang: languageNow };
    req.mode = how;
    if (generative) {
      if (fromLibrary || (replay && answer?.source === "library"))
        req.practice = true;
    }
    // Guided chats keep only a signed goal and the last exchange. Beginning
    // a new guided question or leaving this mode drops the other context.
    const earlier =
      !follow ||
      (guidedAI && (how !== "coach" || replay)) ||
      (how === "coach" && answer?.source === "generated" && !guidedAI)
        ? undefined
        : replay
          ? answer?.earlier
          : asFollow && answer
            ? {
                question:
                  answer.source === "live"
                    ? answer.question
                    : (answer.about ?? answer.question),
                subject: answer.source === "live" ? answer.about : undefined,
                explanation:
                  expanded || answer.source === "generated"
                    ? answer.lesson.explanation
                    : undefined,
                context:
                  answer.source === "generated"
                    ? {
                        text: answer.lesson.explanation,
                        proof: answer.proof,
                        ...(answer.goal ? { goal: answer.goal } : {}),
                      }
                    : undefined,
                topic: answer.source === "retrieval" ? answer.topic : undefined,
              }
            : undefined;
    if (earlier) {
      req.previous = earlier.subject ?? earlier.question;
      if (earlier.topic) req.topic = earlier.topic;
      if (earlier.context) req.context = earlier.context;
    }
    const controller = new AbortController();
    pending.current = controller;
    if (automatic) setRecovery("checking");
    warn(undefined);
    setElapsed(0);
    wait(true);
    type(question);
    const timeout = setTimeout(
      () => controller.abort(),
      generative ? 250000 : 35000,
    );
    try {
      const r = await fetch("/api/teacher", {
        method: "POST",
        credentials: "omit",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify(req),
      });
      if (!r.ok && r.status !== 429) throw Error();
      const data: Reply = await r.json();
      if (pending.current !== controller) return;
      if (automatic && data.source !== "live") {
        // The recheck may only replace the warning with a verified fact.
        setRecovery("failed");
        return;
      }
      if (!("lesson" in data)) {
        if (
          live &&
          how === "explain" &&
          data.source === "unconfirmed" &&
          data.retry === true
        ) {
          setRecovery("waiting");
          // Capture the exact original context, including the effective
          // subject of a follow-up. Never persist it or enqueue a second retry.
          const timer = window.setTimeout(() => {
            if (recheck.current === timer)
              void ask(
                question,
                asFollow,
                gradeNow,
                languageNow,
                how,
                replay,
                fromLibrary,
                true,
              );
          }, recheckDelayMs);
          recheck.current = timer;
          return;
        }
        warn(data.source);
        return;
      }
      if (automatic) setRecovery("recovered");
      show({
        ...data,
        question,
        guided: how === "coach",
        turn: ++turn.current,
        earlier:
          data.source === "reference" && data.about
            ? { question: data.about }
            : data.source === "retrieval" ||
                data.source === "generated" ||
                data.source === "live"
              ? earlier
              : undefined,
      });
      type("");
      guess(undefined);
      link(true);
      if (
        how !== "coach" &&
        (data.source === "generated" || data.source === "reference")
      )
        select("explain");
      reveal(how === "explain");
      showMore(false);
      practiceNow(how === "quiz");
    } catch {
      if (pending.current === controller) {
        if (automatic) setRecovery("failed");
        else warn("network");
      }
    } finally {
      clearTimeout(timeout);
      if (pending.current === controller) {
        pending.current = null;
        wait(false);
      }
    }
  }
  const lesson =
    answer?.source === "generated" || answer?.source === "live"
      ? undefined
      : answer?.lesson;
  const questionPair = curious[band];
  const suggestedFollowUp = [
    tr("What if a cat is in the dark?", "अँधेरे में इनसे क्या मदद मिलती है?"),
    tr(
      "What would happen to a lake in winter if it sank instead?",
      "अगर बर्फ डूब जाती तो सर्दियों में झील पर क्या असर पड़ता?",
    ),
    tr(
      "How do they know how far away an insect is?",
      "उन्हें कैसे पता चलता है कि कीड़ा कितनी दूर है?",
    ),
    tr(
      "Would it move faster in a lower circular orbit?",
      "अगर कक्षा की त्रिज्या कम हो जाए तो चाल कैसे बदलेगी?",
    ),
  ][band];
  const correct = !!lesson && attempt === lesson.correct;
  const topicName = tr("Study room", "पढ़ाई कक्ष");
  const library = tr("Lesson library", "पाठ संग्रह");
  return (
    <div className={"family " + s.page} lang={lang}>
      <Head>
        <title>{topicName} · Navin Bharati Book House</title>
        <meta
          name="description"
          content="Explore school questions, worked examples and practice in English and Hindi."
          key="description"
        />
      </Head>
      <header className={s.bar}>
        <div className={s.inside}>
          <BookshopMark />
          <div className={s.actions}>
            <a href="/" className={s.back}>
              <Icon name="book" />
              {tr("Bookshop", "किताबों की दुकान")}
            </a>
            <select
              aria-label="Language / भाषा"
              value={lang}
              disabled={busy}
              onChange={(e) => {
                const l = e.target.value as Language;
                resetRecovery();
                language(l);
                warn(undefined);
                if (answer && !draft.trim())
                  void ask(
                    answer.source === "generated" && answer.goal
                      ? answer.goal
                      : answer.source === "reference" ||
                          answer.source === "live"
                        ? answer.question
                        : (answer.about ?? answer.question),
                    false,
                    grade,
                    l,
                    mode,
                    true,
                  );
                else show(undefined);
              }}
            >
              <option value="en">English</option>
              <option value="hi">हिन्दी</option>
            </select>
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className={s.main}>
        <div className={s.toolbar}>
          <div className={s.room}>
            <span className={s.dot} />
            {topicName}
          </div>
          <div className={s.actions}>
            {!answer && !draft && !busy && (
              <a className={s.replay} href={"/teacher/recovery?lang=" + lang}>
                <Icon name="shield" />
                {tr("Recovery demo", "स्रोत जाँच का डेमो")}
              </a>
            )}
            {!answer && !draft && !busy && (
              <a className={s.replay} href={"/teacher/replay?lang=" + lang}>
                <Icon name="replay" />
                {tr("Replay 16 answers", "16 जवाब फिर से देखो")}
              </a>
            )}
            {(answer || draft || notice || busy) && (
              <button
                className={s.reset}
                type="button"
                onClick={() => {
                  clear();
                  field.current?.focus();
                }}
              >
                <Icon name="plus" />
                {tr("New question", "नया सवाल")}
              </button>
            )}
            <select
              aria-label={tr("Your class", "तुम्हारी कक्षा")}
              disabled={busy}
              value={grade}
              onChange={(e) => {
                const g = Number(e.target.value);
                resetRecovery();
                choose(g);
                warn(undefined);
                if (answer && !draft.trim())
                  void ask(
                    answer.source === "generated" && answer.goal
                      ? answer.goal
                      : answer.source === "reference" ||
                          answer.source === "live"
                        ? answer.question
                        : (answer.about ?? answer.question),
                    false,
                    g,
                    lang,
                    mode,
                    true,
                  );
                else show(undefined);
              }}
            >
              {Array.from({ length: 12 }, (_, i) => (
                <option value={i + 1} key={i}>
                  {tr("Class", "कक्षा")} {i + 1}
                </option>
              ))}
            </select>
          </div>
        </div>
        {!answer && (
          <div className={s.hero}>
            <div>
              <h1>
                {tr("What are you", "आज तुम क्या")}{" "}
                <em>{tr("curious", "जानना")}</em> {tr("about?", "चाहते हो?")}
              </h1>
              <p>
                {tr(
                  "Ask about a lesson, work through homework or explore a big idea.",
                  "पाठ समझो, होमवर्क में मदद लो या कोई नया विचार खोजो।",
                )}
              </p>
            </div>
            <div className={s.art}>
              <Telescope />
            </div>
          </div>
        )}
        {answer?.source === "live" && (
          <article className={s.card}>
            {answer.earlier && (
              <div className={s.earlier}>
                <span>{tr("Your previous question", "तुम्हारा पिछला सवाल")}</span>
                <strong>{answer.earlier.question}</strong>
                {answer.earlier.explanation && (
                  <p>{answer.earlier.explanation}</p>
                )}
              </div>
            )}
            <div className={s.sourceLine}>
              <span className={s.aiLabel}>
                <Icon name="world" />
                {tr("Online sources", "ऑनलाइन स्रोत")}
              </span>
              <span>
                {tr("Class", "कक्षा")} {grade}
              </span>
            </div>
            <h1 tabIndex={-1} ref={result}>
              {answer.question}
            </h1>
            <section aria-live="polite" className={s.evidence}>
              <strong>
                <Icon name="shield" />
                {tr(
                  "Checked against the publisher’s data",
                  "प्रकाशक के आँकड़ों से जाँच की गई",
                )}
              </strong>
              <div className={s.aiText}>
                <p>{answer.lesson.explanation}</p>
                <SourceLink source={answer.citation} hi={hi} />
              </div>
            </section>
          </article>
        )}
        {answer?.source === "generated" && (
          <article className={s.card}>
            {answer.goal && answer.earlier && (
              <div className={s.goal}>
                <span>{tr("Learning goal", "सीखने का लक्ष्य")}</span>
                <strong>{answer.goal}</strong>
              </div>
            )}
            {answer.earlier && (
              <div className={s.earlier}>
                <span>
                  {answer.goal
                    ? tr("Last step", "पिछला कदम")
                    : tr("Your previous question", "तुम्हारा पिछला सवाल")}
                </span>
                {!answer.goal && <strong>{answer.earlier.question}</strong>}
                {answer.earlier.explanation && (
                  <p>{answer.earlier.explanation}</p>
                )}
              </div>
            )}
            <div className={s.sourceLine}>
              <span className={s.aiLabel}>
                <Icon name="book" />{" "}
                {answer.teachingNote
                  ? tr("Study note", "अध्ययन नोट")
                  : generative + " · " + tr("Local AI", "स्थानीय एआई")}
              </span>
              <span>
                {tr("Class", "कक्षा")} {grade} ·{" "}
                {answer.mode === "coach"
                  ? tr("Guided lesson", "निर्देशित पाठ")
                  : answer.mode === "hint"
                    ? tr("Hint", "संकेत")
                    : answer.mode === "quiz"
                      ? tr("Practice question", "अभ्यास प्रश्न")
                      : tr("Explanation", "उत्तर")}
              </span>
            </div>
            <h1 tabIndex={-1} ref={result}>
              {answer.question}
            </h1>
            <div className={s.aiText} aria-live="polite">
              <Explanation
                text={answer.lesson.explanation}
                check={answer.teachingNote ? undefined : answer.verification}
                hi={hi}
              />
              {answer.teachingNote && (
                <StudySource id={answer.teachingNote} hi={hi} />
              )}
            </div>
            <div className={s.adjust}>
              {answer.mode === "coach" && follow && (
                <>
                  <button
                    type="button"
                    className={s.secondary}
                    disabled={busy}
                    onClick={() => field.current?.focus()}
                  >
                    {tr("Try my answer", "जवाब लिखो")}
                  </button>
                  <button
                    type="button"
                    className={s.secondary}
                    disabled={busy}
                    onClick={() =>
                      void ask(
                        tr("Give me a smaller hint.", "एक छोटा संकेत दो।"),
                        true,
                        grade,
                        lang,
                        "coach",
                      )
                    }
                  >
                    {tr("Smaller hint", "छोटा संकेत")}
                  </button>
                  <button
                    type="button"
                    className={s.secondary}
                    disabled={busy}
                    onClick={() =>
                      void ask(
                        answer.goal ?? answer.question,
                        false,
                        grade,
                        lang,
                        "explain",
                      )
                    }
                  >
                    {tr("Show explanation", "पूरा जवाब देखो")}
                  </button>
                </>
              )}
              {answer.mode === "hint" && (
                <button
                  type="button"
                  className={s.secondary}
                  disabled={busy}
                  onClick={() =>
                    void ask(
                      answer.question,
                      false,
                      grade,
                      lang,
                      "explain",
                      true,
                    )
                  }
                >
                  {tr("Show explanation", "पूरा जवाब देखो")}
                  <Icon name="arrow" />
                </button>
              )}
              {answer.mode === "quiz" && follow && (
                <button
                  type="button"
                  className={s.secondary}
                  disabled={busy}
                  onClick={() => field.current?.focus()}
                >
                  {tr("Try my answer", "जवाब लिखो")}
                  <Icon name="bend" />
                </button>
              )}
              {answer.mode === "explain" && follow && (
                <>
                  <button
                    type="button"
                    className={s.secondary}
                    disabled={busy}
                    onClick={() =>
                      void ask(
                        questionPair.some((v) => v === answer.question)
                          ? suggestedFollowUp
                          : tr(
                              "Can you give another example?",
                              "एक और उदाहरण से समझाओ।",
                            ),
                        true,
                        grade,
                        lang,
                        "explain",
                      )
                    }
                  >
                    <Icon name="bend" />
                    {questionPair.some((v) => v === answer.question)
                      ? suggestedFollowUp
                      : tr("Give another example", "एक और उदाहरण")}
                  </button>
                  <button
                    type="button"
                    className={s.secondary}
                    disabled={busy}
                    onClick={() =>
                      void ask(
                        tr(
                          "Explain that in simpler words.",
                          "इसे और आसान शब्दों में समझाओ।",
                        ),
                        true,
                        grade,
                        lang,
                        "explain",
                      )
                    }
                  >
                    <Icon name="hint" />
                    {tr("Simplify", "आसान भाषा में")}
                  </button>
                </>
              )}
            </div>
          </article>
        )}
        {answer && lesson && (
          <article className={s.card}>
            {answer.earlier && (
              <div className={s.earlier}>
                <span>{tr("Your previous question", "तुम्हारा पिछला सवाल")}</span>
                <strong>{answer.earlier.question}</strong>
                {answer.earlier.explanation && (
                  <p>{answer.earlier.explanation}</p>
                )}
              </div>
            )}
            <span className={s.caption}>
              {answer.source === "reference" ? (
                tr("Science lesson · Class ", "विज्ञान का पाठ · कक्षा ") + grade
              ) : answer.source === "retrieval" ? (
                <>
                  {tr("AI-matched notes", "एआई से चुना पाठ")} · E5 ·{" "}
                  {tr("Class", "कक्षा")} {grade}
                  {answer.title && " · " + answer.title}
                </>
              ) : answer.source === "model" ? (
                tr(
                  "AI answer · Check with a teacher",
                  "एआई जवाब · शिक्षक से जाँच कराओ",
                )
              ) : answer.source === "math" ? (
                tr("Maths solver", "गणित हल")
              ) : (
                library
              )}
            </span>
            <h1 tabIndex={-1} ref={result}>
              {answer.source === "reference"
                ? answer.question
                : (answer.about ?? answer.question)}
            </h1>
            {answer.source !== "reference" && answer.about && (
              <strong>{answer.question}</strong>
            )}
            {answer.guided && lesson.skill === "lever" && (
              <StudySource id="lever" hi={hi} />
            )}
            {answer.guided &&
              !expanded &&
              (lesson.problem ? (
                <MathsCoach
                  key={answer.turn}
                  initial={lesson.problem}
                  grade={grade}
                  lang={lang}
                  disabled={busy}
                />
              ) : (
                <ConceptCoach
                  key={answer.turn}
                  lesson={lesson}
                  grade={grade}
                  lang={lang}
                  disabled={busy}
                />
              ))}
            {!answer.guided && !expanded && !practice && (
              <div className={s.tip}>
                <strong>{tr("A small hint", "छोटा संकेत")}</strong>
                <p>{lesson.hint}</p>
              </div>
            )}
            {expanded ? (
              <div className={s.explain}>
                <Explanation
                  text={lesson.explanation}
                  check={
                    "verification" in answer ? answer.verification : undefined
                  }
                  hi={hi}
                />
                <div className={s.tip}>
                  <strong>{tr("Try this example", "उदाहरण देखो")}</strong>
                  <p>{lesson.example}</p>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className={s.secondary}
                onClick={() => reveal(true)}
              >
                {tr("Show explanation", "समझाओ")}
                <Icon name="arrow" />
              </button>
            )}
            {answer.source === "reference" &&
              !answer.verification &&
              (expanded || correct || answer.guided) && (
                <>
                  {answer.reference === "air" && (
                    <StudySource id="pot" hi={hi} />
                  )}
                  <StudySource id={answer.reference} hi={hi} />
                </>
              )}
            {expanded &&
              (answer.source === "library" || answer.source === "reference") &&
              follow && (
                <div className={s.adjust}>
                  {[
                    tr("Explain more simply", "आसान भाषा में समझाओ"),
                    tr("Go deeper", "विस्तार से समझाओ"),
                  ].map((label, i) => (
                    <button
                      key={label}
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void ask(label, true, grade, lang, "explain")
                      }
                      className={s.secondary}
                    >
                      <Icon name={i === 0 ? "hint" : "book"} />
                      {label}
                    </button>
                  ))}
                </div>
              )}
            {answer.guided && !expanded ? null : !practice ? (
              <button
                type="button"
                className={s.practice}
                onClick={() => practiceNow(true)}
              >
                <Icon name="quiz" />
                {tr("Try a practice question", "अभ्यास करो")}
              </button>
            ) : (
              <div className={s.practiceBox}>
                <h2>{lesson.check}</h2>
                <div className={s.options}>
                  {lesson.choices.map((text, i) => (
                    <button
                      type="button"
                      key={i}
                      disabled={correct}
                      aria-pressed={i === attempt}
                      className={
                        i === attempt ? (correct ? s.correct : s.wrong) : ""
                      }
                      onClick={() => guess(i)}
                    >
                      {text}
                    </button>
                  ))}
                </div>
                <div role="status">
                  {attempt !== undefined && (
                    <p>
                      {correct ? (
                        <>
                          <strong>{tr("That’s right!", "बिल्कुल सही!")}</strong>{" "}
                          {lesson.reason}
                        </>
                      ) : (
                        <>
                          <strong>
                            {tr("Try once more.", "फिर कोशिश करो।")}
                          </strong>{" "}
                          {lesson.hint}
                        </>
                      )}
                    </p>
                  )}
                </div>
                {correct &&
                  !expanded &&
                  answer.source === "reference" &&
                  answer.verification?.status === "supported" &&
                  [
                    ...new Set(
                      answer.verification.claims.map((c) => c.reference),
                    ),
                  ].map((id) => <StudySource key={id} id={id} hi={hi} />)}
                {attempt !== undefined && !correct && !more && (
                  <button
                    className={s.secondary}
                    type="button"
                    onClick={() => showMore(true)}
                  >
                    {tr("Walk me through it", "हल दिखाओ")}
                  </button>
                )}
                {more && !correct && (
                  <p>
                    {lesson.choices[lesson.correct]} · {lesson.reason}
                  </p>
                )}
              </div>
            )}
          </article>
        )}
        <form
          className={s.ask}
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            void ask(draft, !!answer);
          }}
        >
          {answer && (
            <label className={s.follow}>
              <input
                type="checkbox"
                checked={follow}
                disabled={busy}
                onChange={(e) => {
                  resetRecovery();
                  link(e.target.checked);
                }}
              />
              {tr(
                guidedAI
                  ? "Use my original topic and last exchange"
                  : answer.source === "generated"
                    ? "Use the last exchange for context"
                    : "Use my last question for context",
                guidedAI
                  ? "मेरा मूल विषय और पिछली बातचीत ध्यान में रखो"
                  : answer.source === "generated"
                    ? "पिछला सवाल और जवाब ध्यान में रखो"
                    : "पिछला सवाल भी ध्यान में रखो",
              )}
            </label>
          )}
          {mode === "coach" && !continuing && (
            <p className={s.intro}>
              {tr(
                "Work through one step at a time. Try 3x + 5 = 20 or ask about a lesson.",
                "एक बार में एक कदम सीखो। 3x + 5 = 20 आज़माओ या पाठ का सवाल पूछो।",
              )}
            </p>
          )}
          <textarea
            ref={field}
            maxLength={360}
            minLength={continuing ? 1 : 2}
            required
            rows={2}
            disabled={busy}
            aria-label={tr("Your question", "तुम्हारा सवाल")}
            aria-describedby="privacy"
            placeholder={
              continuing
                ? tr("Try an answer or ask for help…", "जवाब लिखो या मदद माँगो…")
                : answer
                  ? tr("Ask a follow-up…", "अगला सवाल पूछो…")
                  : tr("Type your question here…", "यहाँ अपना सवाल लिखो…")
            }
            value={draft}
            onChange={(e) => {
              resetRecovery();
              type(e.target.value);
              warn(undefined);
            }}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <div className={s.sendRow}>
            <div
              className={s.modes}
              role="group"
              aria-label={tr("How should I help?", "कैसे मदद करूँ?")}
            >
              {controls.map(([id, icon, label]) => (
                <button
                  type="button"
                  aria-pressed={mode === id}
                  key={id}
                  onClick={() => {
                    resetRecovery();
                    select(id);
                  }}
                  disabled={busy}
                >
                  <Icon name={icon} />
                  {label}
                </button>
              ))}
            </div>
            <button
              type="submit"
              className={s.send}
              disabled={busy || draft.trim().length < (continuing ? 1 : 2)}
            >
              {busy ? tr("Thinking…", "सोच रहा हूँ…") : tr("Ask", "पूछो")}
              <Icon name="send" />
            </button>
          </div>
        </form>
        {recovery && (
          <div className={s.waiting}>
            <span role="status">
              {recovery === "waiting"
                ? outageMessage[lang]
                : recovery === "checking"
                  ? tr(
                      "Checking the sources again…",
                      "स्रोतों की फिर से जाँच हो रही है…",
                    )
                  : recovery === "failed"
                    ? stillUnavailable[lang]
                    : tr(
                        "Verified on the automatic recheck.",
                        "दोबारा जाँच करने पर जवाब की पुष्टि हो गई।",
                      )}
            </span>
            {(recovery === "waiting" || recovery === "checking") && (
              <button type="button" onClick={cancel}>
                {tr("Stop recheck", "दोबारा जाँच रोकें")}
              </button>
            )}
          </div>
        )}
        {busy && recovery !== "checking" && generative && (
          <div className={s.waiting}>
            <span role="status">
              {tr(
                live
                  ? "Preparing an answer and checking available sources…"
                  : "Preparing an answer on this computer…",
                live
                  ? "जवाब तैयार हो रहा है और उपलब्ध स्रोत जाँचे जा रहे हैं…"
                  : "इसी कंप्यूटर पर जवाब तैयार हो रहा है…",
              )}
            </span>
            <span>
              {elapsed} {tr("sec", "सेकंड")}
            </span>
            <button type="button" onClick={cancel}>
              {tr("Cancel", "रोकें")}
            </button>
          </div>
        )}
        {busy && recovery !== "checking" && !generative && (
          <p role="status" className={s.privacy}>
            {tr(
              "Checking the study notes… Choose New question to cancel.",
              "पाठ खोज रहे हैं… रोकने के लिए नया सवाल चुनो।",
            )}
          </p>
        )}
        {notice && (
          <p role="alert" className={s.notice}>
            {messages[notice]}
          </p>
        )}
        <p id="privacy" className={s.privacy}>
          <Icon name="shield" />
          {tr(
            "Leave out names, phone numbers and private codes.",
            "नाम, फ़ोन नंबर और निजी कोड मत लिखो।",
          )}
        </p>
        {live && (
          <p className={s.privacy}>
            <Icon name="world" />
            {tr(
              "Explain checks selected online sources. Your questions stay with NBBH.",
              "समझाओ मोड में चुनिंदा ऑनलाइन स्रोतों की जाँच होती है। आपके सवाल NBBH के पास ही रहते हैं।",
            )}
          </p>
        )}
        {generative && !answer && (
          <div className={s.model}>
            <div>
              <strong>
                {tr(
                  "Ask " + generative + " · Local AI",
                  generative + " से पूछो · स्थानीय एआई",
                )}
              </strong>
              <p>
                {tr(
                  "Ask a new question or try this one. You can ask a follow-up when the answer arrives.",
                  "अपना सवाल लिखो या यहाँ से शुरू करो। जवाब मिलने पर उससे जुड़ा अगला सवाल भी पूछ सकते हो।",
                )}
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void ask(questionPair[hi ? 1 : 0])}
            >
              {questionPair[hi ? 1 : 0]}
              <Icon name="arrow" />
            </button>
          </div>
        )}
        {retrieval && !answer && (
          <div className={s.model}>
            <div>
              <strong>{tr("Explore with local AI", "एआई के साथ जानो")}</strong>
              <p>
                {tr(
                  "E5 matches your question to study notes. Ask a follow-up in your own words.",
                  "एआई तुम्हारे सवाल के लिए पाठ ढूँढता है। फिर अपने शब्दों में अगला सवाल पूछो।",
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void ask(aiExamples[band][hi ? 1 : 0])}
              disabled={busy}
            >
              {aiExamples[band][hi ? 1 : 0]}
              <Icon name="arrow" />
            </button>
          </div>
        )}
        <section className={s.explore}>
          <h2>
            {answer
              ? tr("Explore another idea", "और जानो")
              : tr("Try a question", "कोई सवाल चुनो")}
          </h2>
          <div className={s.grid}>
            {topics.map((item, i) => (
              <button
                key={i}
                className={s.sample}
                type="button"
                disabled={busy}
                onClick={() =>
                  void ask(
                    item[hi ? 1 : 0],
                    false,
                    grade,
                    lang,
                    mode,
                    false,
                    true,
                  )
                }
              >
                <span className={s.subject}>
                  <span>
                    <Icon
                      name={
                        i === 0
                          ? "science"
                          : i === 1
                            ? "maths"
                            : band === 0
                              ? "book"
                              : "world"
                      }
                    />
                  </span>
                  {subjects[i]}
                </span>
                <b>{item[hi ? 1 : 0]}</b>
                <Icon name="arrow" />
              </button>
            ))}
          </div>
          <details className={s.browse}>
            <summary>{tr("More practice topics", "और अभ्यास के विषय")}</summary>
            <div>
              {[
                ...starters.flatMap((group, i) =>
                  i === band ? [] : [...group],
                ),
                ["What is a fraction?", "भिन्न क्या है?"],
                ["How does the water cycle work?", "जल चक्र क्या है?"],
                ["What is 20% of 150?", "150 का 20% कितना है?"],
                ["What is gravity?", "गुरुत्वाकर्षण क्या है?"],
                ["Why do we have day and night?", "दिन और रात कैसे होते हैं?"],
                ["What is an algorithm?", "एल्गोरिदम क्या है?"],
                ...aiExamples.filter((_, i) => !retrieval || i !== band),
              ].map(([en, hindi]) => (
                <button
                  type="button"
                  key={en}
                  disabled={busy}
                  className={s.secondary}
                  onClick={() =>
                    void ask(
                      tr(en, hindi),
                      false,
                      grade,
                      lang,
                      mode,
                      false,
                      true,
                    )
                  }
                >
                  {tr(en, hindi)}
                </button>
              ))}
            </div>
          </details>
        </section>
        <p className={s.disclaimer}>
          {modelEnabled
            ? tr(
                "AI can make mistakes. Check important answers with a teacher. Finish with New question on a shared device.",
                "एआई गलती कर सकता है। ज़रूरी जवाब शिक्षक से जाँच लो। साझा फ़ोन पर अंत में नया सवाल चुनो।",
              )
            : tr(
                "Practice mode · Selected lessons and maths work here. Open-ended AI answers are off.",
                "अभ्यास मोड · चुने हुए पाठ और गणित उपलब्ध हैं। अन्य एआई जवाब अभी बंद हैं।",
              )}
        </p>
      </main>
    </div>
  );
}
