import { fraction, gcd } from "./math.ts";
import type { Language, Problem } from "./types.ts";

type Ratio = readonly [number, number];
type Step = {
  question: string;
  clue: string;
  worked: string;
  target: Ratio;
  errors?: [Ratio, string][];
  variable?: boolean;
};
const one = (n: number): Ratio => [n, 1];

// Accept equivalent forms without evaluating an expression, rounding, or
// labelling a parse failure as a misconception.
function parseRatio(input: string, variable: boolean) {
  if (input.length > 40) return;
  const normalized = input
    .trim()
    .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 2406))
    .replace(/[−–]/g, "-");
  const s = variable ? normalized.replace(/^x\s*=\s*/i, "") : normalized;
  const match =
    /^([+-]?)(?:(\d{1,13})(?:\s*\/\s*(\d{1,13}))?|(\d{0,13})\.(\d{1,12}))$/.exec(
      s,
    );
  if (!match) return;
  const sign = match[1] === "-" ? -1n : 1n;
  if (match[5])
    return [
      sign * BigInt(match[4] + match[5]),
      10n ** BigInt(match[5].length),
    ] as const;
  const d = BigInt(match[3] ?? 1);
  if (d === 0n) return;
  return [sign * BigInt(match[2]), d] as const;
}
export function assess(step: Step, input: string, lang: Language) {
  const hi = lang === "hi";
  const got = parseRatio(input, !!step.variable);
  if (!got)
    return {
      state: "format",
      text: hi
        ? "एक संख्या, दशमलव या भिन्न लिखो। हर शून्य नहीं हो सकता।"
        : "Enter one number, decimal or fraction with a nonzero denominator.",
    } as const;
  const equal = ([n, d]: Ratio) => got[0] * BigInt(d) === BigInt(n) * got[1];
  if (equal(step.target)) return { state: "right", text: step.worked } as const;
  const mistake = step.errors?.find(([value]) => equal(value));
  const direction =
    got[0] * BigInt(step.target[1]) > BigInt(step.target[0]) * got[1];
  return {
    state: "retry",
    text:
      mistake?.[1] ??
      (direction
        ? hi
          ? "मान ज़्यादा है। "
          : "That value is too large. "
        : hi
          ? "मान कम है। "
          : "That value is too small. ") + step.clue,
  } as const;
}

export function steps(p: Problem, lang: Language): Step[] {
  const t = (en: string, hi: string) => (lang === "hi" ? hi : en);
  const a = p.a;
  if (p.kind === "linear") {
    const term = a === 1 ? "x" : a + "x";
    const n = p.y - p.b,
      inverse = (p.b < 0 ? " + " : " − ") + Math.abs(p.b);
    const divide: Step = {
      variable: true,
      target: [n, a],
      question: term + " = " + n + ".  x = ?",
      clue: t(
        "Divide both sides by the number multiplying x.",
        "x के गुणांक से दोनों पक्षों को भाग दो।",
      ),
      worked: "x = " + n + " ÷ " + a + " = " + fraction(n, a),
      errors: [
        [
          one(n),
          t(
            "You found the value of " + a + "x. Now find the value of one x.",
            "तुमने " + a + "x का मान निकाला। अब एक x का मान निकालो।",
          ),
        ],
      ],
    };
    if (!p.b) return [divide];
    const isolate: Step = {
      target: one(n),
      variable: a === 1,
      question:
        t("First isolate ", "पहले अलग करो ") + term + ".  " + term + " = ?",
      clue: t(
        "Undo the constant on both sides using the opposite operation.",
        "अचर हटाने के लिए दोनों तरफ़ उलटी क्रिया करो।",
      ),
      worked: term + " = " + p.y + inverse + " = " + n,
      errors: [
        [
          one(p.y + p.b),
          t(
            "The sign went the wrong way. What cancels the constant on the left?",
            "चिह्न जाँचो। बाईं ओर का अचर किस क्रिया से हटेगा?",
          ),
        ],
        [
          [n, a],
          t(
            "That is x. This box asks for " + a + "x before you divide.",
            "यह x का मान है। यहाँ भाग देने से पहले " + a + "x का मान चाहिए।",
          ),
        ],
      ],
    };
    return a === 1 ? [isolate] : [isolate, divide];
  }
  if (p.kind === "fractions") {
    const { b, c, d, subtract } = p;
    const den = (b / gcd(b, d)) * d,
      left = a * (den / b),
      right = c * (den / d);
    const n = left + (subtract ? -right : right),
      op = subtract ? " − " : " + ";
    const out: Step[] = [];
    if (b !== d) {
      out.push({
        target: one(den),
        question:
          t(
            "What is the smallest common denominator of ",
            "इन हरों का सबसे छोटा समापवर्त्य क्या है ",
          ) +
          b +
          t(" and ", " और ") +
          d +
          "?",
        clue: t(
          "List multiples of the larger denominator. Which is also divisible by the smaller one?",
          "बड़े हर के गुणज गिनो। कौन-सा छोटे हर से भी पूरा बँटता है?",
        ),
        worked: b + " × " + den / b + " = " + den + " = " + d + " × " + den / d,
        errors: [
          [
            one(b + d),
            t(
              "Adding denominators changes the piece size. Look for a multiple of both.",
              "हर जोड़ने से हिस्से का आकार बदल जाता है। दोनों का साझा गुणज खोजो।",
            ),
          ],
          [
            one(b * d),
            t(
              "That is a common multiple. Can you find a smaller one?",
              "यह एक साझा गुणज है। क्या इससे छोटा भी है?",
            ),
          ],
        ],
      });
      for (const [numerator, bottom, converted] of [
        [a, b, left],
        [c, d, right],
      ]) {
        if (bottom === den) continue;
        out.push({
          target: one(converted),
          question: numerator + "/" + bottom + " = ?/" + den,
          clue: t(
            "Multiply the numerator by the same factor as the denominator.",
            "हर को जिस संख्या से गुणा किया, उसी से अंश को गुणा करो।",
          ),
          worked: numerator + " × " + den / bottom + " = " + converted,
          errors: [
            [
              one(numerator),
              t(
                "Changing just the denominator changes the fraction's value.",
                "सिर्फ़ हर बदलने से भिन्न का मान बदल जाता है।",
              ),
            ],
          ],
        });
      }
    }
    out.push({
      target: [n, den],
      question: left + "/" + den + op + right + "/" + den + " = ?",
      clue: t(
        "Both fractions now count equal pieces. Combine the top numbers and keep the bottom number.",
        "अब हिस्से बराबर हैं। ऊपर की संख्याओं पर क्रिया करो और हर वही रखो।",
      ),
      worked: "(" + left + op + right + ")/" + den + " = " + fraction(n, den),
      errors: [
        [
          [a + (subtract ? -c : c), b + d],
          t(
            "These pieces already have a common size. Adding the bottom numbers would change it.",
            "अब टुकड़े बराबर हैं। हर जोड़ने से उनका आकार बदल जाएगा।",
          ),
        ],
        [
          [n, 2 * den],
          t(
            "Count the pieces, keeping their size the same.",
            "टुकड़ों को गिनो। उनका आकार वही रखो।",
          ),
        ],
        [
          one(n),
          t(
            "That is the number of pieces. What fraction of the whole is it?",
            "यह टुकड़ों की संख्या है। ये पूरे का कितना भाग हैं?",
          ),
        ],
      ],
    });
    return out;
  }
  if (p.kind === "percent") {
    const n = a * p.p;
    return [
      {
        question:
          lang === "hi" ? a + " का 1% कितना है?" : "What is 1% of " + a + "?",
        target: [a, 100],
        clue: t(
          "Share the whole into 100 equal parts.",
          "पूरी मात्रा को 100 बराबर भागों में बाँटो।",
        ),
        worked: a + " ÷ 100 = " + a / 100,
        errors: [
          [
            [a, 10],
            t(
              "That gives 10%. Make each share ten times smaller.",
              "यह 10% है। हर हिस्सा इसका दसवाँ भाग होना चाहिए।",
            ),
          ],
        ],
      },
      ...(p.p === 1
        ? []
        : [
            {
              question:
                lang === "hi"
                  ? a + " का " + p.p + "% कितना है?"
                  : "What is " + p.p + "% of " + a + "?",
              target: [n, 100] as Ratio,
              clue: t(
                "Multiply the value of one percent by " + p.p + ".",
                "एक प्रतिशत के मान को " + p.p + " से गुणा करो।",
              ),
              worked: a / 100 + " × " + p.p + " = " + n / 100,
              errors: [
                [
                  one(n),
                  t(
                    "Percent means per hundred. Where is the division by 100?",
                    "प्रतिशत का मतलब सौ में से है। 100 से भाग देना कहाँ छूटा?",
                  ),
                ],
              ] as [Ratio, string][],
            },
          ]),
    ];
  }
  const { b, op } = p;
  const preceding: Step[] = [];
  if (op === "+" || op === "-") {
    const add = op === "+",
      gap = add ? (10 - (a % 10)) % 10 : a % 10;
    if (gap > 0 && gap < b)
      preceding.push({
        question:
          t(
            "How far to the next multiple of ten in this direction? ",
            "इस दिशा में दस के अगले गुणज तक कितने कदम हैं? ",
          ) +
          a +
          (add ? " + ?" : " − ?"),
        target: one(gap),
        clue: t(
          "Look at the ones digit. Stop at the first zero in the ones place.",
          "इकाई का अंक देखो। जहाँ इकाई शून्य हो, वहाँ रुको।",
        ),
        worked: a + " " + op + " " + gap + " = " + (add ? a + gap : a - gap),
      });
  }
  const value: Ratio =
    op === "÷" ? [a, b] : one(op === "+" ? a + b : op === "-" ? a - b : a * b);
  const expr = a + " " + op + " " + b;
  const clue =
    op === "×"
      ? t(
          "Count equal groups. Adding the two numbers counts just two piles.",
          "बराबर समूह गिनो। केवल दोनों संख्याएँ जोड़ने से दो ढेर गिने जाएँगे।",
        )
      : op === "÷"
        ? t(
            "What number times " + b + " gives " + a + "? A fraction is fine.",
            "किस संख्या को " +
              b +
              " से गुणा करने पर " +
              a +
              " आएगा? भिन्न भी लिख सकते हो।",
          )
        : preceding.length
          ? t(
              "Take the remaining " +
                (b - preceding[0].target[0]) +
                " steps after reaching the ten.",
              "दहाई तक पहुँचने के बाद बचे हुए " +
                (b - preceding[0].target[0]) +
                " कदम चलो।",
            )
          : op === "+"
            ? t("Count forward from the first number.", "पहली संख्या से आगे गिनो।")
            : t("Count back from the first number.", "पहली संख्या से पीछे गिनो।");
  return [
    ...preceding,
    {
      question: expr + " = ?",
      target: value,
      clue,
      worked: expr + " = " + fraction(...value),
    },
  ];
}

// A new transfer problem uses smaller numbers after support, then increases
// difficulty after an independent solution. Never repeat the previous prompt.
export function nextProblem(
  p: Problem,
  round: number,
  supported: boolean,
  grade: number,
): Problem {
  const k = round + 1,
    hard = !supported && grade >= 4;
  if (p.kind === "linear") {
    const a = hard ? 3 + k : 2,
      b = hard ? -k : k,
      solution = hard ? k + 4 : k + 1;
    return { kind: "linear", a, b, y: a * solution + b };
  }
  if (p.kind === "percent")
    return {
      kind: "percent",
      a: hard ? 80 + 20 * k : 100 * k,
      p: hard ? 15 + 5 * k : 10,
    };
  if (p.kind === "fractions") {
    const b = hard ? 2 + k : k < 5 ? 4 : 4 + k;
    return {
      kind: "fractions",
      a: hard ? 1 : 1 + (k % 3),
      b,
      c: 1,
      d: hard ? 2 * b : b,
      subtract: p.subtract,
    };
  }
  const { op } = p;
  const b = hard ? 4 + k : 2 + k,
    n = hard ? 12 + 3 * k : 5 + k;
  return { kind: "pair", a: op === "÷" ? b * n : n, b, op };
}
export function label(p: Problem, lang: Language) {
  if (p.kind === "linear")
    return (
      (p.a === 1 ? "" : p.a) +
      "x " +
      (p.b < 0 ? "− " : "+ ") +
      Math.abs(p.b) +
      " = " +
      p.y
    );
  if (p.kind === "fractions")
    return p.a + "/" + p.b + (p.subtract ? " − " : " + ") + p.c + "/" + p.d;
  if (p.kind === "percent")
    return lang === "hi" ? p.a + " का " + p.p + "%" : p.p + "% of " + p.a;
  return p.a + " " + p.op + " " + p.b;
}
