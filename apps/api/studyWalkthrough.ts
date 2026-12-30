import { readFile } from "node:fs/promises";

// Only the fixed demo, never student activity. No filename comes from the request.
const names = [
  "guided-entry",
  "both-entry",
  ...["CIAAW", "PubChem"].flatMap((source) =>
    [1, 2, 3, 4, 5].map((step) => source + "-" + step),
  ),
];

export async function studyWalkthrough() {
  const screens = await Promise.all(
    names.map((name) =>
      readFile("apps/api/walkthrough/" + name + ".png", "base64"),
    ),
  );
  return { screens };
}
