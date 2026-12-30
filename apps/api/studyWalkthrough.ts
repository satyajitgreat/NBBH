import { readFile } from "node:fs/promises";
import {
  verifiedWalkthrough,
  walkthroughCaptures,
} from "../../packages/contracts/studySources.ts";

// Only the fixed demo, never student activity. No filename comes from the request.
export async function studyWalkthrough() {
  const screens = await Promise.all(
    walkthroughCaptures.map(([name]) =>
      readFile("apps/api/walkthrough/" + name + ".png", "base64"),
    ),
  );
  return { screens: await verifiedWalkthrough(screens) };
}
