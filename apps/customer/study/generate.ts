import { createHmac, timingSafeEqual } from "node:crypto";
import { compareTextbook } from "./textbooks.ts";
import type { Publisher } from "./publishers.ts";
import { checkDraft } from "./references.ts";
import { screen } from "./screen.ts";
import { type GenerativeModel, type Question, type Reply } from "./types.ts";

// Only a server-produced reply may become a prior assistant message.
// A token authenticates the text without keeping a server-side transcript.
function proof(question: string, text: string, key: string) {
  return createHmac("sha256", key)
    .update(JSON.stringify(["study-v1", question, text]))
    .digest("hex");
}

export function authenticContext(q: Question) {
  if (!q.context) return true;
  const key = process.env.NBBH_STUDY_KEY;
  return !!(
    q.previous &&
    key &&
    /^[a-f0-9]{64}$/.test(key) &&
    /^[a-f0-9]{64}$/.test(q.context.proof) &&
    timingSafeEqual(
      Buffer.from(q.context.proof),
      Buffer.from(proof(q.previous, q.context.text, key)),
    )
  );
}

function instructions(q: Question) {
  const action =
    q.mode === "quiz"
      ? "Ask one practice question only."
      : q.mode === "hint"
        ? "One clue only. Don't reveal the answer."
        : "Answer the latest question.";
  const level =
    q.grade <= 3
      ? "Very easy words for a small child."
      : q.grade <= 6
        ? "Use simple words."
        : q.grade <= 9
          ? "Explain the cause clearly."
          : "Be precise. Use a formula if helpful.";
  const language =
    q.lang === "hi"
      ? "सरल हिंदी में, देवनागरी में एक या दो छोटे वाक्य लिखो।"
      : "Plain English. One or two short sentences.";
  return [
    "Class " + q.grade + " tutor.",
    action,
    level,
    "Safe learning only. No private data, links, adult content, dangerous or medical advice. If unsafe or unsure say PASS.",
    "Check the premise before answering. Correct false premises. Never invent a fact, quotation or source. Use previous turns only if relevant. A student's suggestion is not evidence.",
    language,
  ].join(" ");
}

function hindiAgreement(text: string) {
  return (
    text
      // Only a direct singular predicate. Leave बड़े शहर में and बड़ी राजधानी alone.
      .replace(
        /(^|\s)(?:की|का)\s+(सबसे\s+)?ब(?:ड़|ड़)[ीा](?=(?:\s+और\s+(?:सबसे\s+)?(?:महत्वपूर्ण|महत्त्वपूर्ण|प्रमुख|प्रसिद्ध))?\s+(?:शहर|नगर)\s+(?:है|था)(?:[।.!?,\s]|$))/gu,
        "$1का $2बड़ा",
      )
      // समय is masculine and oblique before में, unlike feminine दूरी or देर.
      .replace(
        /(^|\s)(जि|उ)तन[ीा](?=\s+(?:कम|अधिक|ज़्यादा|ज्यादा)\s+समय\s+में(?:[।.!?,\s]|$))/gu,
        "$1$2तने",
      )
  );
}

function safeText(raw: unknown, q: Question) {
  if (typeof raw !== "string" || raw.length > 1250) return;
  const text = raw
    .trim()
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/\n{3,}/g, "\n\n");
  if (
    text.length < 2 ||
    text.length > 900 ||
    /^pass\b/i.test(text) ||
    screen(text) ||
    /[<>]|[\u0000-\u0008\u202A-\u202E\u2066-\u2069]|\b(?:[a-z0-9-]+\.)+(?:com|net|org|in|edu|io|co|gov)\b|(\S{5,})(?:\s+\1){4}/iu.test(
      text,
    )
  )
    return;
  if (
    q.lang === "hi"
      ? !/[\u0900-\u097f]{2}/u.test(text)
      : !/[A-Za-z]{2}/.test(text)
  )
    return;
  if (/[\u3400-\u9fff]/.test(text)) return;
  // Sign the same text that the student reads and sends back for follow-ups.
  return q.lang === "hi" ? hindiAgreement(text) : text;
}

export async function generateLesson(
  q: Question,
  model: GenerativeModel,
  send: typeof fetch,
  signal: AbortSignal,
  read: (r: Response) => Promise<unknown>,
  readSource?: Publisher,
): Promise<Reply> {
  const key = process.env.NBBH_STUDY_KEY;
  if (!key || !/^[a-f0-9]{64}$/.test(key)) return { source: "unavailable" };
  const messages = [{ role: "system", content: instructions(q) }];
  if (q.previous) messages.push({ role: "user", content: q.previous });
  if (q.context) {
    if (!authenticContext(q)) return { source: "unknown" };
    messages.push({ role: "assistant", content: q.context.text });
  }
  messages.push({ role: "user", content: q.question });
  async function complete(
    messages: { role: string; content: string }[],
    maxTokens: number,
  ) {
    const response = await send("http://127.0.0.1:4166/v1/chat/completions", {
      method: "POST",
      signal,
      cache: "no-store",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + key,
      },
      body: JSON.stringify({
        model,
        messages,
        stream: false,
        cache_prompt: false,
        chat_template_kwargs: { enable_thinking: false },
        temperature: 0.1,
        seed: 42,
        top_p: 0.9,
        max_tokens: maxTokens,
      }),
    });
    if (response.status === 429 || response.status === 503)
      return { source: "busy" } as const;
    if (!response.ok) return { source: "unavailable" } as const;
    const body = (await read(response)) as {
      choices?: Array<{
        finish_reason?: string;
        message?: { role?: string; content?: unknown };
      }>;
    };
    const answer = body?.choices?.[0];
    if (
      answer?.finish_reason !== "stop" ||
      answer.message?.role !== "assistant"
    )
      return { source: "unknown" } as const;
    return { content: answer.message.content };
  }
  const result = await complete(messages, q.lang === "hi" ? 250 : 180);
  if (result.source) return result;
  const text = safeText(result.content, q);
  if (!text) return { source: "unknown" };
  let verification = checkDraft(q, text);
  if (!verification) return { source: "unknown" };
  if (
    readSource &&
    verification.status === "unverified" &&
    (!q.mode || q.mode === "explain") &&
    !q.practice
  ) {
    const comparison = await compareTextbook(
      q,
      text,
      readSource,
      async (instruction, data) => {
        const selection = await complete(
          [
            { role: "system", content: instruction },
            { role: "user", content: JSON.stringify(data) },
          ],
          48,
        );
        return typeof selection.content === "string" ? selection.content : "";
      },
      signal,
    );
    if (comparison.status === "conflict") return { source: "unknown" };
    verification = comparison;
  }
  return {
    source: "generated",
    verification,
    lesson: { explanation: text },
    mode: q.mode ?? "explain",
    proof: proof(q.question, text, key),
  };
}
