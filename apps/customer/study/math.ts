import { rotate } from "./lessons.ts";
import type { Lesson, Problem, Question } from "./types.ts";

export function gcd(a: number, b: number) {
  while (b) [a, b] = [b, a % b];
  return Math.abs(a);
}
export function fraction(n: number, d: number) {
  const g = gcd(n, d);
  return d === g ? String(n / g) : n / g + "/" + d / g;
}

// Parse a small, bounded grammar. Never run the student's text as code.
// Values and intermediate products below stay within exact integer range.
export function calculate(q: Question): Lesson | undefined {
  const say = (en: string, hi: string) => (q.lang === "hi" ? hi : en);
  const s = q.question
    .toLowerCase()
    .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 2406))
    .replace(/[−–]/g, "-")
    .trim()
    .replace(
      /^(?:what is|what's|calculate|solve|how do i add|how much is|find|evaluate|हल करो|बताओ|कितना है)\s+/u,
      "",
    )
    .replace(/[?।!.]+$/u, "")
    .replace(/\s*(?:हल करो|हल करें|कितना है|कितने हैं|कैसे जोड़ें|क्या है|=)\s*$/u, "")
    .trim()
    .replace(/\s*(?:plus|जोड़)\s*/g, "+")
    .replace(/\s*(?:minus|घटा)\s*/g, "-")
    .replace(/\s*(?:times|गुणा)\s*/g, "×")
    .replace(/\s*(?:divided by|भाग)\s*/g, "÷")
    .replace(/\s*([+\-*/×÷%=x])\s*/g, "$1");
  const question = (
    problem: Problem,
    hint: string,
    explanation: string,
    example: string,
    check: string,
    options: string[],
    reason: string,
  ): Lesson =>
    rotate(
      {
        problem,
        hint,
        explanation,
        example,
        check,
        choices: options,
        correct: 0,
        reason,
      },
      s.length + q.grade,
    );
  const linear = s.match(/^(\d{0,4})x([+-])(\d{1,5})=(-?\d{1,5})$/);
  if (linear) {
    const a = Number(linear[1] || 1),
      b = (linear[2] === "+" ? 1 : -1) * Number(linear[3]),
      y = Number(linear[4]);
    if (!a) return;
    const n = y - b,
      x = fraction(n, a),
      operation = (b < 0 ? "+ " : "− ") + Math.abs(b);
    return question(
      { kind: "linear", a, b, y },
      say(
        "Undo the constant first. Do the same thing on both sides.",
        "पहले अचर पद हटाओ। दोनों तरफ़ एक ही क्रिया करो।",
      ),
      say(
        "Apply " + operation + " on both sides. Then divide by " + a + ".",
        "दोनों तरफ़ " + operation + " करो। फिर " + a + " से भाग दो।",
      ) +
        "\n" +
        a +
        "x = " +
        y +
        " " +
        operation +
        " = " +
        n +
        "\nx = " +
        n +
        " ÷ " +
        a +
        " = " +
        x,
      say("Check by putting the value back.", "मान वापस रखकर जाँचो।") +
        " " +
        a +
        " × (" +
        x +
        ") " +
        linear[2] +
        " " +
        linear[3] +
        " = " +
        y,
      "2x + 3 = 11.  x = ?",
      ["4", "7", "8"],
      "2 × 4 + 3 = 11",
    );
  }
  const parts = s.match(/^(\d{1,4})\/(\d{1,4})([+-])(\d{1,4})\/(\d{1,4})$/);
  if (parts) {
    const a = +parts[1],
      b = +parts[2],
      op = parts[3],
      c = +parts[4],
      d = +parts[5];
    if (!b || !d) return zero(q);
    const den = (b / gcd(b, d)) * d,
      left = a * (den / b),
      right = c * (den / d),
      n = left + (op === "+" ? right : -right);
    const result = fraction(n, den);
    return question(
      { kind: "fractions", a, b, c, d, subtract: op === "-" },
      say(
        "First make the pieces the same size. Find a number divisible by both bottom numbers.",
        "पहले हिस्सों को बराबर आकार का बनाओ। ऐसी संख्या खोजो जो दोनों हरों से विभाजित हो।",
      ),
      say(
        "Use " + den + " as the common denominator.",
        "समान हर " + den + " लो।",
      ) +
        "\n" +
        a +
        "/" +
        b +
        " = " +
        left +
        "/" +
        den +
        "    ·    " +
        c +
        "/" +
        d +
        " = " +
        right +
        "/" +
        den +
        "\n(" +
        left +
        " " +
        op +
        " " +
        right +
        ") / " +
        den +
        " = " +
        n +
        "/" +
        den +
        (result === n + "/" + den ? "" : " = " + result),
      say(
        "Think of a strip split into " +
          den +
          " equal parts. Count " +
          left +
          " parts, then " +
          (op === "+" ? "add " : "subtract ") +
          right +
          ".",
        "एक पट्टी के " +
          den +
          " बराबर भाग हैं। पहले " +
          left +
          " भाग लो, फिर " +
          right +
          " भाग " +
          (op === "+" ? "जोड़ो।" : "घटाओ।"),
      ),
      "1/3 " + op + " 1/6 = ?",
      op === "+" ? ["1/2", "2/9", "1/3"] : ["1/6", "0", "1/3"],
      "1/3 = 2/6.   2/6 " + op + " 1/6 = " + (op === "+" ? "3/6 = 1/2" : "1/6"),
    );
  }
  const percent = s.match(/^(\d{1,4})%of\s*(\d{1,6})$/);
  const hindiPercent = s.match(/^(\d{1,6})\s*का\s*(\d{1,4})%$/);
  if (percent || hindiPercent) {
    const p = Number(percent?.[1] ?? hindiPercent?.[2]),
      a = Number(percent?.[2] ?? hindiPercent?.[1]);
    return question(
      { kind: "percent", p, a },
      say("Percent means out of 100.", "प्रतिशत का मतलब है हर 100 में से।"),
      say(
        "Multiply by the percentage and divide by 100.",
        "प्रतिशत से गुणा करो और 100 से भाग दो।",
      ) +
        "\n" +
        a +
        " × " +
        p +
        " ÷ 100 = " +
        a * p +
        " ÷ 100 = " +
        (a * p) / 100,
      say(
        "10% of 80 means one tenth of 80, which is 8.",
        "80 का 10% यानी उसका दसवाँ हिस्सा, जो 8 है।",
      ),
      say("What is 25% of 80?", "80 का 25% कितना है?"),
      ["20", "25", "40"],
      "25/100 = 1/4.   80 ÷ 4 = 20",
    );
  }
  const pair = s.match(/^(\d{1,6})([+\-*/×÷x])(\d{1,6})$/);
  if (!pair) return;
  const a = +pair[1],
    b = +pair[3],
    op = pair[2].replace(/[x*]/, "×").replace("/", "÷");
  if (op === "÷" && !b) return zero(q);
  const add = op === "+",
    sub = op === "-",
    mul = op === "×";
  const result = add
    ? String(a + b)
    : sub
      ? String(a - b)
      : mul
        ? String(a * b)
        : fraction(a, b);
  const step =
    add || sub ? Math.min(b, add ? (10 - (a % 10)) % 10 : a % 10) : 0;
  const hint = add
    ? say("Can you make a group of ten first?", "क्या पहले दस का समूह बना सकते हो?")
    : sub
      ? say("Count back in small steps.", "छोटे कदमों में पीछे गिनो।")
      : mul
        ? say("Think of equal groups.", "बराबर समूहों के बारे में सोचो।")
        : say(
            "Share the first number equally among the groups.",
            "पहली संख्या को बराबर समूहों में बाँटो।",
          );
  const explanation =
    step > 0 && step < b
      ? a +
        " " +
        op +
        " " +
        step +
        " = " +
        (add ? a + step : a - step) +
        "\n" +
        (add ? a + step : a - step) +
        " " +
        op +
        " " +
        (b - step) +
        " = " +
        result
      : mul && b >= 11 && b % 10 !== 0
        ? a +
          " × (" +
          (b - (b % 10)) +
          " + " +
          (b % 10) +
          ") = " +
          a * (b - (b % 10)) +
          " + " +
          a * (b % 10) +
          " = " +
          result
        : op === "÷"
          ? say(
              "Find the number that gives " +
                a +
                " when multiplied by " +
                b +
                ".",
              "वह संख्या खोजो जिसे " + b + " से गुणा करने पर " + a + " मिले।",
            )
          : add
            ? say("Join the two amounts together.", "दोनों संख्याओं को मिलाओ।")
            : sub
              ? say(
                  "Move " + b + " steps left from " + a + " on a number line.",
                  "संख्या रेखा पर " + a + " से " + b + " कदम बाएँ चलो।",
                )
              : say(
                  "Count " + b + " groups of " + a + ".",
                  "हर समूह में " + a + " हैं। ऐसे " + b + " समूह गिनो।",
                );
  const verify = add
    ? result + " − " + b + " = " + a
    : sub
      ? result + " + " + b + " = " + a
      : mul
        ? b + " × " + a + " = " + result
        : "(" + result + ") × " + b + " = " + a;
  const next = add ? 9 : sub ? 4 : mul ? 18 : 6;
  return question(
    { kind: "pair", a, b, op: op as "+" | "-" | "×" | "÷" },
    hint,
    explanation + "\n" + a + " " + op + " " + b + " = " + result,
    say("Check it another way. ", "दूसरे तरीके से जाँचो। ") + verify,
    (add ? "6 + 3" : sub ? "7 − 3" : mul ? "6 × 3" : "18 ÷ 3") + " = ?",
    [String(next), String(next + 1), String(next - 1)],
    add ? "6 + 1 + 1 + 1 = 9" : sub ? "4 + 3 = 7" : "6 + 6 + 6 = 18",
  );
}
function zero(q: Question): Lesson {
  const hi = q.lang === "hi";
  return {
    hint: hi
      ? "शून्य से गुणा करने पर क्या मिलता है?"
      : "What happens when you multiply by zero?",
    explanation: hi
      ? "शून्य से भाग परिभाषित नहीं है। किसी भी संख्या को शून्य से गुणा करने पर शून्य मिलता है, इसलिए हमें भाग का एक निश्चित मान नहीं मिलता।"
      : "Division by zero is undefined. Multiplying any number by zero gives zero, so there is no unique answer when dividing by zero.",
    example: "5 ÷ 0 = ?    ·    0 × ? ≠ 5",
    check: "0 ÷ 5 = ?",
    choices: ["5", "0", "1"],
    correct: 1,
    reason: "5 × 0 = 0",
  };
}
