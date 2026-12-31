import { useEffect, useRef, useState } from "react";
import { assess, label, nextProblem, steps } from "./coachMath";
import { transfer } from "./transfer";
import { screen } from "./screen";
import type { Language, Lesson, Problem } from "./types";
import s from "./coach.module.css";

type Props = { lang: Language; grade: number; disabled: boolean };
const wording = (lang: Language) => (en: string, hi: string) =>
  lang === "hi" ? hi : en;

// Make equal-sized parts visible without labelling the sum. Omit very thin
// slices and improper fractions, which cannot fit into a single strip.
function FractionBars({ problem: p }: { problem: Problem }) {
  if (p.kind !== "fractions" || p.a > p.b || p.c > p.d || p.b > 16 || p.d > 16)
    return null;
  return (
    <div className={s.bars} aria-hidden="true">
      {[
        [p.a, p.b],
        [p.c, p.d],
      ].map(([n, d], i) => (
        <div key={i}>
          <span>
            {n}/{d}
          </span>
          <div>
            {Array.from({ length: d }, (_, k) => (
              <span key={k} className={k < n ? s.fill : undefined} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function MathsCoach({
  initial,
  lang,
  grade,
  disabled,
}: Props & { initial: Problem }) {
  const t = wording(lang);
  const [problem, setProblem] = useState(initial);
  const [part, setPart] = useState(0);
  const [value, setValue] = useState("");
  const [message, setMessage] = useState("");
  const [misses, setMisses] = useState(0);
  const [clue, setClue] = useState(false);
  const [support, setSupport] = useState(false);
  const [history, record] = useState<boolean[]>([]);
  const [seen, remember] = useState([label(initial, lang)]);
  const field = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const task = steps(problem, lang);
  const current = task[part];
  const finished = part === task.length;
  const round = history.length;
  const independent = history.filter(Boolean).length;
  useEffect(() => {
    if (finished) heading.current?.focus();
    else if (round || part) field.current?.focus();
  }, [round, part, finished]);

  function advance(shown = false) {
    setValue("");
    setClue(false);
    setMisses(0);
    if (shown) setSupport(true);
    setMessage(
      shown && part + 1 === task.length
        ? t("The worked step is above.", "ऊपर हल देखो।")
        : shown
          ? t(
              "Step shown. Try the next one yourself.",
              "हल दिखाया गया। अगला कदम खुद आज़माओ।",
            )
          : t("That step works.", "यह कदम सही है।"),
    );
    if (part + 1 === task.length) record([...history, !support && !shown]);
    setPart(part + 1);
  }
  function check() {
    if (!current || disabled) return;
    const attempt = assess(current, value, lang);
    // Large legitimate answers may look like a phone number. Clear other
    // sensitive input immediately. A step is never sent back to the server.
    if (attempt.state !== "right" && screen(value)) {
      setValue("");
      setMessage(
        t(
          "Enter just the number. Leave out personal details.",
          "सिर्फ़ संख्या लिखो। निजी जानकारी मत डालो।",
        ),
      );
      return;
    }
    if (attempt.state === "right") return advance();
    if (attempt.state === "retry") {
      setSupport(true);
      setMisses(misses + 1);
    }
    setMessage(attempt.text);
    field.current?.select();
  }
  function next() {
    let k = round;
    let p = nextProblem(problem, k, support, grade);
    while (seen.includes(label(p, lang)))
      p = nextProblem(problem, ++k, support, grade);
    remember([...seen, label(p, lang)]);
    setProblem(p);
    setPart(0);
    setSupport(false);
    setMessage("");
  }
  return (
    <section
      className={s.guide}
      aria-label={t("Guided maths", "गणित का मार्गदर्शन")}
    >
      <div className={s.head}>
        <strong>
          {t("Problem ", "सवाल ")}
          {finished ? round : round + 1} / 3
        </strong>
        <span>
          {t("Solved without help", "बिना मदद हल किए")} · {independent}
        </span>
      </div>
      <div className={s.track} aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className={i < round ? (history[i] ? s.done : s.helped) : undefined}
          />
        ))}
      </div>
      <div className={s.equation}>{label(problem, lang)}</div>
      <FractionBars problem={problem} />
      {part > 0 && (
        <ol className={s.work}>
          {task.slice(0, part).map((step, i) => (
            <li key={i}>{step.worked}</li>
          ))}
        </ol>
      )}
      {!finished ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            check();
          }}
          autoComplete="off"
        >
          <fieldset disabled={disabled}>
            <legend>
              {t("Step ", "कदम ")}
              {part + 1} / {task.length}
            </legend>
            <label htmlFor="study-number" className={s.prompt}>
              {current.question}
            </label>
            <div className={s.row}>
              <input
                id="study-number"
                ref={field}
                value={value}
                dir="ltr"
                spellCheck={false}
                maxLength={40}
                aria-describedby="study-number-note"
                autoComplete="off"
                onChange={(e) => {
                  setValue(e.target.value);
                  setMessage("");
                }}
              />
              <button type="submit" disabled={!value.trim()}>
                {t("Check step", "कदम जाँचो")}
              </button>
            </div>
            <small id="study-number-note">
              {t(
                "Numbers, fractions or decimals. Your working stays on this device.",
                "संख्या, भिन्न या दशमलव लिखो। तुम्हारा अभ्यास इसी डिवाइस पर रहता है।",
              )}
            </small>
            <div className={s.row}>
              {!clue && (
                <button
                  type="button"
                  className={s.outline}
                  onClick={() => {
                    setClue(true);
                    setSupport(true);
                  }}
                >
                  {t("Get a clue", "संकेत लो")}
                </button>
              )}
              {(clue || misses > 1) && (
                <button
                  type="button"
                  className={s.outline}
                  onClick={() => advance(true)}
                >
                  {t("Show this step", "यह कदम दिखाओ")}
                </button>
              )}
            </div>
            {clue && <p className={s.note}>{current.clue}</p>}
          </fieldset>
        </form>
      ) : (
        <div>
          <h2 ref={heading} tabIndex={-1}>
            {round === 3
              ? t("Practice complete", "अभ्यास पूरा हुआ")
              : t("Problem solved", "सवाल हल हुआ")}
          </h2>
          <p>
            {round === 3
              ? independent === 3
                ? t(
                    "You solved all three independently. Explain the method to someone in your own words.",
                    "तीनों सवाल तुमने खुद हल किए। अब तरीका अपने शब्दों में समझाओ।",
                  )
                : t(
                    "Review the steps above. Try the method once on paper without looking.",
                    "ऊपर के कदम दोहराओ। फिर बिना देखे कागज़ पर एक बार कोशिश करो।",
                  )
              : support
                ? t(
                    "Try the same skill with friendlier numbers.",
                    "यही तरीका आसान संख्याओं के साथ आज़माओ।",
                  )
                : t(
                    "Try the same idea with different numbers.",
                    "इसी तरीके को नई संख्याओं से आज़माओ।",
                  )}
          </p>
          {round < 3 && (
            <button type="button" disabled={disabled} onClick={next}>
              {support
                ? t("Practise again", "फिर अभ्यास करो")
                : t("Next challenge", "अगली चुनौती")}
            </button>
          )}
        </div>
      )}
      <div role="status">{message && <p className={s.note}>{message}</p>}</div>
    </section>
  );
}

export function ConceptCoach({
  lesson,
  lang,
  grade,
  disabled,
}: Props & { lesson: Lesson }) {
  const t = wording(lang);
  const application = transfer(lesson.skill, lang, grade);
  const [first, pick] = useState<number>();
  const [second, predict] = useState<number>();
  const [hint, reveal] = useState(false);
  const [help, assist] = useState(false);
  const [applied, start] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (applied) heading.current?.focus();
  }, [applied]);
  const item = applied ? application : undefined;
  const answer = item?.correct ?? lesson.correct;
  const choice = item ? second : first;
  const done = answer === choice;
  const why = item?.why ?? lesson.reason;
  return (
    <section className={s.guide} aria-label={t("Guided lesson", "निर्देशित पाठ")}>
      <div className={s.head}>
        <strong>
          {item
            ? t("Apply it", "अब लागू करो")
            : t("Think it through", "सोचकर बताओ")}
        </strong>
        {application && <span>{item ? 2 : 1} / 2</span>}
      </div>
      {!item && <p>{lesson.hint}</p>}
      {item && help && <p className={s.note}>{lesson.reason}</p>}
      <h2 ref={heading} tabIndex={-1}>
        {item?.prompt ?? lesson.check}
      </h2>
      <div className={s.row}>
        {(item?.choices ?? lesson.choices).map((value, i) => (
          <button
            key={value}
            type="button"
            aria-pressed={choice === i}
            disabled={disabled || done}
            className={choice === i ? (done ? s.right : s.wrong) : s.outline}
            onClick={() => {
              if (i !== answer) assist(true);
              if (item) predict(i);
              else pick(i);
            }}
          >
            {value}
          </button>
        ))}
      </div>
      <div role="status">
        {choice !== undefined && (
          <p className={s.note}>
            {done ? (
              <>
                <strong>{t("That’s right!", "बिल्कुल सही!")} </strong>
                {why}
              </>
            ) : item ? (
              <>
                {t("Reconsider your prediction. ", "दोबारा सोचो। ")}
                {why}
              </>
            ) : (
              <>
                {t(
                  "Try once more. Look at this example. ",
                  "फिर कोशिश करो। यह उदाहरण देखो। ",
                )}
                {lesson.example}
              </>
            )}
          </p>
        )}
        {hint && choice === undefined && (
          <p className={s.note}>{lesson.example}</p>
        )}
      </div>
      {!done && !item && choice === undefined && !hint && (
        <button
          className={s.outline}
          type="button"
          disabled={disabled}
          onClick={() => {
            reveal(true);
            assist(true);
          }}
        >
          {t("Give me an example", "एक उदाहरण दो")}
        </button>
      )}
      {done && application && !item && (
        <button type="button" disabled={disabled} onClick={() => start(true)}>
          {t("Apply this idea", "इसका उपयोग करो")}
        </button>
      )}
      {done && (!application || item) && (
        <p>
          {help
            ? t(
                "Say what changed your mind. Which clue helped you?",
                "बताओ कि तुम्हारी सोच कैसे बदली। किस संकेत ने मदद की?",
              )
            : t(
                "Explain why the other choice would fail in this example.",
                "समझाओ कि इस उदाहरण में दूसरा विकल्प सही क्यों नहीं है।",
              )}
        </p>
      )}
    </section>
  );
}
