import { readFileSync } from "node:fs";

// Invalid UTF-8 cannot be replaced silently in a file whose digest we report.
// Preserve any BOM in the file bytes and let the JSON or CSV parser handle it.
export function readEvidence(path) {
  return new TextDecoder("utf-8", {fatal:true,ignoreBOM:true}).decode(readFileSync(path));
}

// Parse the complete JSON grammar first. Then inspect member names in the
// original text because JSON.parse keeps only the last duplicate value.
export function reviewJson(raw, reviver = (key, value, context) => {
  if (typeof value === "number" &&
      (!Number.isSafeInteger(value) || !/^-?\d+(?:\.0+)?$/.test(context.source)))
    throw Error("Expected exact integer control totals");
  return value;
}) {
  const text = raw.replace(/^\uFEFF/, "");
  const parsed = JSON.parse(text, reviver);
  const stack = [];
  for (const [token, member] of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (token === "{") stack.push(new Set());
    else if (token === "}") stack.pop();
    else if (member) {
      const key = JSON.parse(token.slice(0, -member.length));
      const fields = stack.at(-1);
      if (fields.has(key)) throw Error("Duplicate JSON field in review evidence");
      fields.add(key);
    }
  }
  return parsed;
}
