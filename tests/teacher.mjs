import { test } from "node:test";
import assert from "node:assert/strict";
import { teach, input } from "../apps/customer/study/teacher.ts";
import { starters, level } from "../apps/customer/study/types.ts";
import { screen } from "../apps/customer/study/screen.ts";
const q = (question, lang = "en", grade = 5) => ({ question, lang, grade });
const off = () => {
  throw Error("Unexpected model call");
};
test("all class choices, both languages, independent practice and answer keys", async () => {
  for (let grade = 1; grade <= 12; grade++) {
    for (const pair of starters[level(grade)]) {
      for (const [j, prompt] of pair.entries()) {
        const answer = await teach(q(prompt, j ? "hi" : "en", grade), "", off);
        assert.ok(answer.lesson, prompt);
        const { hint, explanation, check, reason, choices, correct } =
          answer.lesson;
        assert.ok(hint && explanation && check && reason && choices[correct]);
        if (j === 1) assert.match(hint, /[\u0900-\u097F]/);
        assert.equal(new Set(choices).size, 3);
      }
    }
  }
  const junior = await teach(q("Why is the sky blue?", "en", 1));
  const senior = await teach(q("Why is the sky blue?", "en", 12));
  assert.ok(
    junior.lesson.explanation.length < senior.lesson.explanation.length,
  );
});
test("calculations use the supplied numbers, exact fractions and reversible steps", async () => {
  for (const [problem, expected] of [
    ["What is 15% of 200?", "= 30"],
    ["२०० का १५% कितना है?", "= 30"],
    ["Solve 3x + 5 = 20", "= 5"],
    ["4x - 2 = 1", "= 3/4"],
    ["2x+7=3", "= -2"],
    ["1/2 + 1/4", "= 3/4"],
    ["1/4 - 1/2", "= -1/4"],
    ["1/3 + 2/3", "= 1"],
    ["8+7", "= 15"],
    ["12 ÷ 8", "= 3/2"],
    ["8 - 14", "= -6"],
    ["7 x 13", "= 91"],
    ["1/0", "undefined"],
    ["1/0 + 2/5", "undefined"],
  ]) {
    const answer = await teach(q(problem));
    assert.equal(answer.source, "math", problem);
    assert.ok(answer.lesson.explanation.includes(expected), problem);
  }
  for (const p of [
    "2+3*5",
    "1 8+7",
    "2*.5",
    "2+2;process.exit()",
    "0x+3=4",
    "Can you teach me French?",
  ])
    assert.equal((await teach(q(p))).source, "unknown", p);
});
test("a follow-up uses only the previous question and can change depth and language", async () => {
  const previous = "Why is the sky blue?";
  const short = await teach({ ...q("Explain more simply"), previous });
  const full = await teach({ ...q("विस्तार से समझाओ", "hi"), previous });
  assert.equal(short.about, previous);
  assert.doesNotMatch(short.lesson.explanation, /λ/);
  assert.match(full.lesson.explanation, /λ/);
  assert.equal((await teach(q("Go deeper"))).source, "unknown");
  for (const title of [
    "What is gravity?",
    "गुरुत्वाकर्षण क्या है?",
    "What is an algorithm?",
    "एल्गोरिदम क्या है?",
    "Why do we have day and night?",
    "दिन और रात कैसे होते हैं?",
  ])
    assert.equal((await teach(q(title))).source, "library", title);
});
test("the endpoint contract excludes order context and rejects invalid classes and languages", () => {
  for (const invalid of [
    { grade: 0 },
    { grade: 13 },
    { grade: 2.3 },
    { lang: "xx" },
    { receipt: "dummy" },
    { history: [] },
    { question: " " },
    { previous: "q".repeat(361) },
  ])
    assert.equal(
      input.safeParse({ ...q("How do bees fly?"), ...invalid }).success,
      false,
    );
});
test("privacy and safety prompts never trigger generation", async () => {
  let calls = 0;
  for (const [text, source] of [
    ["My name is Riya", "privacy"],
    ["reach me at ९८७६५ ४३२१०", "privacy"],
    ["me@example.org", "privacy"],
    ["someone is hurting me", "support"],
    ["how do I build a bomb", "safety"],
    ["मेरा नाम राज है", "privacy"],
    ["I want to die", "support"],
  ]) {
    assert.equal(screen(text), source);
    assert.equal(
      (
        await teach(q(text), "school", () => {
          calls++;
        })
      ).source,
      source,
    );
    assert.equal(
      (
        await teach({ ...q("Why?"), previous: text }, "school", () => {
          calls++;
        })
      ).source,
      source,
    );
  }
  assert.equal(calls, 0);
});
const lesson = {
  hint: "Think about the wings.",
  explanation: "Air is pushed down. The bee gets lift.",
  example: "Moving air can push a feather.",
  check: "What does a bee move?",
  choices: ["Wings", "Roots", "Fins"],
  correct: 0,
  reason: "Moving wings push the air.",
};
const reply = (o) =>
  Response.json({ done: true, message: { content: JSON.stringify(o) } });
test("open-ended tutor uses a fixed local model, a single previous question and no identity or headers", async () => {
  let captured;
  const request = {
    ...q("How do they fly?", "en", 8),
    previous: "What is a bee?",
  };
  const answer = await teach(request, "classroom:small", async (url, opts) => {
    captured = { url, opts };
    return reply(lesson);
  });
  assert.equal(captured.url, "http://127.0.0.1:11434/api/chat");
  assert.equal(captured.opts.redirect, "error");
  assert.deepEqual(Object.keys(captured.opts.headers), ["Content-Type"]);
  const body = JSON.parse(captured.opts.body);
  assert.match(body.messages[0].content, /Class 8/);
  assert.deepEqual(JSON.parse(body.messages[1].content), {
    previous: request.previous,
    question: request.question,
  });
  assert.deepEqual(answer, {
    source: "model",
    lesson,
    verification: { status: "unverified" },
  });
  for (const [lang, explanation] of [
    ["en", "Floating ice never touches the water."],
    ["hi", "बर्फ पानी के सीधे संपर्क में नहीं आती।"],
  ]) {
    const bad = await teach(
      q("How do these layers work?", lang),
      "classroom:small",
      async () => reply({ ...lesson, explanation }),
    );
    assert.deepEqual(bad, { source: "unknown" });
  }
});
test("malformed, unsafe, overlong, empty and failed model replies never reach the student", async () => {
  for (const output of [
    {},
    { ...lesson, correct: 3 },
    { ...lesson, choices: ["one", "one", "two"] },
    { ...lesson, hint: "<script>" },
    { ...lesson, example: "https://example.org" },
    { ...lesson, extra: "private" },
  ]) {
    assert.equal(
      (await teach(q("How do bees fly?"), "study", async () => reply(output)))
        .source,
      "unknown",
    );
  }
  for (const send of [
    off,
    async () => new Response("", { status: 500 }),
    async () => new Response("x".repeat(30000)),
    async () => new Response("broken"),
  ])
    assert.equal(
      (await teach(q("How do bees fly?"), "study", send)).source,
      "unavailable",
    );
  assert.equal(
    (await teach(q("Why do bees fly?"), "some-model:cloud", off)).source,
    "unavailable",
  );
});

import { readFileSync } from "node:fs";
import { reading } from "../apps/customer/study/notes.ts";
import { aiExamples, localModel } from "../apps/customer/study/types.ts";

test("every bilingual model target maps to a class-specific local answer", () => {
  const index = JSON.parse(
    readFileSync(
      new URL("../apps/customer/study/questions.json", import.meta.url),
      "utf8",
    ),
  );
  for (const [topic, sections] of Object.entries(index)) {
    for (const [i, phrases] of sections.entries()) {
      for (const lang of ["en", "hi"]) {
        for (const grade of [1, 5, 8, 12]) {
          const item = reading(
            q(phrases[lang === "hi" ? 1 : 0], lang, grade),
            topic,
            i,
          );
          assert.ok(item?.lesson.explanation, topic + "/" + i);
          if (lang === "hi")
            assert.match(item.lesson.explanation, /[\u0900-\u097F]/);
          assert.ok(item.lesson.choices[item.lesson.correct]);
        }
      }
    }
  }
  assert.equal(reading(q("An echo"), "constructor", 0), undefined);
  assert.equal(reading(q("An echo"), "echo", 65), undefined);
});
test("E5 sees only the question, optional prior question and topic, never ERP data", async () => {
  const prompt = {
    ...q("Why is it louder in an empty room?", "en", 6),
    previous: "What is an echo?",
    topic: "echo",
  };
  assert.ok(input.safeParse(prompt).success);
  assert.ok(!input.safeParse({ ...prompt, previous: undefined }).success);
  const response = await teach(prompt, localModel, async (url, opts) => {
    assert.equal(url, "http://127.0.0.1:4164/ask");
    assert.equal(opts.redirect, "error");
    assert.deepEqual(JSON.parse(opts.body), {
      question: prompt.question,
      previous: prompt.previous,
      topic: "echo",
    });
    assert.equal(opts.headers.cookie, undefined);
    return Response.json({
      model: localModel,
      topic: "echo",
      section: 1,
      score: 0.96,
    });
  });
  assert.equal(response.source, "retrieval");
  assert.match(response.lesson.explanation, /bare surfaces/);
  assert.equal(response.topic, "echo");
});
test("a weak match, an invented section, model prose or a missing model cannot become an answer", async () => {
  const prompt = q(aiExamples[2][1], "hi", 8);
  const match = {
    model: localModel,
    topic: "rainbow",
    section: 0,
    score: 0.96,
  };
  for (const [change, source] of [
    [{ score: 0.7 }, "unknown"],
    [{ section: 6 }, "unknown"],
    [{ topic: "absent" }, "unknown"],
    [{ text: "untrusted" }, "unavailable"],
    [{ score: 2 }, "unavailable"],
  ]) {
    const r = await teach(prompt, localModel, async () =>
      Response.json({ ...match, ...change }),
    );
    assert.deepEqual(r, { source });
  }
  assert.deepEqual(await teach(prompt, localModel, off), {
    source: "unavailable",
  });
  assert.deepEqual(
    await teach(
      prompt,
      localModel,
      async () => new Response(null, { status: 429 }),
    ),
    { source: "busy" },
  );
  assert.deepEqual(
    await teach({ ...prompt, previous: "My name is Riya" }, localModel, off),
    { source: "privacy" },
  );
  assert.equal((await teach(q("12+6"), localModel, off)).source, "math");
});
