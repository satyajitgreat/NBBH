import Head from "next/head";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";
import { BookshopMark } from "../../Bookshop";
import { Telescope } from "../../study/Telescope";
import conversations from "../../study/replay.json";
import room from "../../study/teacher.module.css";
import s from "../../study/replay.module.css";

// Only the fixed demo is bundled here. No live chat state or model calls.
const frames = conversations.flatMap(({ grade, lang, turns }) =>
  turns.map((turn, i) => ({
    ...turn,
    grade,
    lang,
    number: i + 1,
    previous: i ? turns[i - 1] : undefined,
  })),
);
const last = frames.length - 1;
const names = { en: "English", hi: "हिन्दी" };
function answerText({
  answer,
  highlight,
}: {
  answer: string;
  highlight?: string;
}) {
  if (!highlight) return answer;
  const [before, after] = answer.split(highlight);
  return (
    <>
      {before}
      <mark>{highlight}</mark>
      {after}
    </>
  );
}

export default function Replay() {
  const router = useRouter();
  const [playing, play] = useState(false);
  const hi = router.query.lang === "hi";
  const tr = (en: string, hindi: string) => (hi ? hindi : en);
  const position = Math.max(
    0,
    frames.findIndex(
      (f) =>
        String(f.grade) === router.query.class &&
        f.number === (router.query.turn === "2" ? 2 : 1),
    ),
  );
  const current = frames[position];
  const languageName = (lang: string) => (lang === "hi" ? names.hi : names.en);
  const classLabel = (grade: number) => tr("Class ", "कक्षा ") + grade;

  function move(index: number, language = hi ? "hi" : "en", auto = false) {
    const frame = frames[index];
    if (!frame) return;
    if (!auto || index === last) play(false);
    void router.replace(
      {
        pathname: router.pathname,
        query: { class: frame.grade, turn: frame.number, lang: language },
      },
      undefined,
      { shallow: true, scroll: false },
    );
  }

  useEffect(() => {
    if (!playing) return;
    const pause = () => {
      if (document.hidden) play(false);
    };
    const duration = Math.max(
      10000,
      (current.question + current.answer).split(/\s+/).length * 500,
    );
    const timer = window.setTimeout(
      () => move(position + 1, undefined, true),
      duration,
    );
    document.addEventListener("visibilitychange", pause);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", pause);
    };
  }, [playing, position, hi]);

  const title = tr("Study Room replay", "पढ़ाई कक्ष की झलक");
  const askUrl = "/teacher?class=" + current.grade + "&lang=" + current.lang;
  return (
    <div
      className={"family " + room.page + " " + s.page}
      lang={hi ? "hi" : "en"}
    >
      <Head>
        <title>{title} · Navin Bharati Book House</title>
      </Head>
      <header className={room.bar}>
        <div className={room.inside}>
          <BookshopMark />
          <div className={room.actions}>
            <a href="/" className={room.back}>
              {tr("Bookshop", "किताबों की दुकान")}
            </a>
            <select
              aria-label="Menu language / मेन्यू की भाषा"
              value={hi ? "hi" : "en"}
              onChange={(e) => move(position, e.target.value)}
            >
              <option value="en" lang="en">
                English
              </option>
              <option value="hi" lang="hi">
                हिन्दी
              </option>
            </select>
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className={room.main}>
        <div className={s.heading}>
          <div>
            <a href={"/teacher?lang=" + (hi ? "hi" : "en")} className={s.back}>
              ← {tr("Study room", "पढ़ाई कक्ष")}
            </a>
            <h1>{title}</h1>
            <p>
              {tr(
                "12 classes · 16 saved answers in English and Hindi",
                "12 कक्षाएँ · अंग्रेज़ी और हिन्दी में सहेजे गए 16 जवाब",
              )}
            </p>
          </div>
          <div className={s.art}>
            <Telescope />
          </div>
        </div>
        <div className={s.layout}>
          <nav
            className={s.choices}
            aria-label={tr("Choose a class", "कक्षा चुनो")}
          >
            <strong>{tr("Choose a class", "कक्षा चुनो")}</strong>
            <div className={s.grid}>
              {conversations.map((c) => (
                <button
                  type="button"
                  key={c.grade}
                  aria-label={
                    classLabel(c.grade) + " · " + languageName(c.lang)
                  }
                  aria-current={c.grade === current.grade ? "step" : undefined}
                  onClick={() =>
                    move(frames.findIndex((f) => f.grade === c.grade))
                  }
                >
                  {c.grade}
                  <span lang={c.lang}>{languageName(c.lang)}</span>
                </button>
              ))}
            </div>
            <p>
              {tr(
                "Each example keeps its original language.",
                "हर उदाहरण अपनी मूल भाषा में है।",
              )}
            </p>
          </nav>
          <div className={s.player}>
            <div className={s.controls}>
              <button
                type="button"
                disabled={!position}
                onClick={() => move(position - 1)}
              >
                <span aria-hidden="true">←</span>
                {tr("Previous", "पिछला")}
              </button>
              <button
                className={s.play}
                type="button"
                onClick={() => {
                  if (position === last) move(0);
                  play(!playing);
                }}
              >
                <svg
                  aria-hidden="true"
                  width="15"
                  height="15"
                  viewBox="0 0 16 16"
                  fill="currentColor"
                >
                  <path
                    d={
                      playing ? "M3 2h4v12H3zM10 2h4v12h-4z" : "M3 1l12 7-12 7z"
                    }
                  />
                </svg>
                {playing
                  ? tr("Pause", "रोकें")
                  : position === last
                    ? tr("Play again", "फिर चलाएँ")
                    : tr("Play", "चलाएँ")}
              </button>
              <button
                type="button"
                disabled={position === last}
                onClick={() => move(position + 1)}
              >
                {tr("Next", "अगला")}
                <span aria-hidden="true">→</span>
              </button>
            </div>
            <div className={s.track} aria-hidden="true">
              {frames.map((f, i) => (
                <span
                  key={i}
                  className={
                    i === position ? s.now : i < position ? s.done : undefined
                  }
                />
              ))}
            </div>
            <div aria-live="polite" aria-atomic="true">
              <div className={s.meta}>
                <span>
                  {classLabel(current.grade)} ·{" "}
                  <span lang={current.lang}>{languageName(current.lang)}</span>
                </span>
                <span>
                  {tr("Answer", "जवाब")} {position + 1} / {frames.length}
                </span>
              </div>
              <article lang={current.lang} className={s.reading}>
                {current.previous && (
                  <div className={s.previous}>
                    <strong>{current.previous.question}</strong>
                    <p>{answerText(current.previous)}</p>
                  </div>
                )}
                <div className={s.caption}>
                  {current.previous
                    ? current.lang === "hi"
                      ? "अगला सवाल"
                      : "Follow-up"
                    : current.lang === "hi"
                      ? "सवाल"
                      : "Question"}
                </div>
                <h2>{current.question}</h2>
                <p className={s.answer}>{answerText(current)}</p>
              </article>
            </div>
            <div className={s.end}>
              <small>
                {tr("Saved from Gemma 4 E2B", "Gemma 4 E2B से सहेजा गया")}
              </small>
              <a className={s.ask} lang={current.lang} href={askUrl}>
                {current.lang === "hi"
                  ? "कक्षा " + current.grade + " में नया सवाल पूछो"
                  : "Ask a new Class " + current.grade + " question"}{" "}
                →
              </a>
            </div>
          </div>
        </div>
        <p className={s.note}>
          {tr(
            "Highlights show corrected Hindi grammar. AI can make mistakes. Check important answers with a teacher.",
            "रंग से दिखाए गए हिस्सों में हिन्दी का व्याकरण सुधारा गया है। एआई से गलती हो सकती है। ज़रूरी जवाब शिक्षक से जाँच लो।",
          )}
        </p>
      </main>
    </div>
  );
}
