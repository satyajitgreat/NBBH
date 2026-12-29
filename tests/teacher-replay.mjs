import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { screen } from "../apps/customer/study/screen.ts";

const classes = JSON.parse(
  readFileSync(
    new URL("../apps/customer/study/replay.json", import.meta.url),
    "utf8",
  ),
);
test("Study Room replay contains the 16 captured exchanges in grade order", () => {
  assert.deepEqual(
    classes.map((c) => c.grade),
    Array.from({ length: 12 }, (_, i) => i + 1),
  );
  assert.deepEqual(
    classes.filter((c) => c.turns.length === 2).map((c) => c.grade),
    [1, 7, 8, 12],
  );
  const answers = classes.flatMap((c) => c.turns);
  assert.equal(answers.length, 16);
  assert.deepEqual(
    answers.filter((t) => t.highlight).map((t) => t.highlight),
    ["नेपाल का सबसे बड़ा और सबसे महत्वपूर्ण शहर", "जितने कम समय में"],
  );
  for (const { lang, turns } of classes) {
    for (const { question, answer, highlight } of turns) {
      assert.equal(screen(question), undefined);
      assert.equal(screen(answer), undefined);
      assert.match(answer, lang === "hi" ? /[\u0900-\u097F]/u : /[a-z]/i);
      if (highlight) assert.equal(answer.split(highlight).length, 2);
    }
  }
  // Fingerprint of the original 12-class demo, including punctuation and highlights.
  assert.equal(
    createHash("sha256").update(JSON.stringify(classes)).digest("hex"),
    "d460aa1c63662c4b091e291c8094338a8825a71f8098b0d54dced7c8a7dbc650",
  );
});
