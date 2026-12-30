import { z } from "zod";

// The 12 fixed captures travel as base64, with up to 192 KiB of PNG per frame.
export const walkthroughScreens = z
  .array(
    z
      .string()
      .min(64)
      .max(262144)
      .regex(/^iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/),
  )
  .length(12);

// SHA-256 of each canonical base64 string, in the player's caption order.
// Review the new images and these pins together whenever the demo is recaptured.
export const walkthroughCaptures = [
  ["guided-entry", "1ac25f8abf199b5293891ed712f4d354354b5083d30e1dbd0a3824caaacdf0e5"],
  ["both-entry", "f5bbb09d45157e0b2287044a53fc8df1872b6846939a11c61185e9f8362c3eff"],
  ["CIAAW-1", "7ae2261b70f8e3fb1da475e7a63b8f57c820956d84edf602eb65781dad21d99d"],
  ["CIAAW-2", "8bf3952c88ec4b6c689bfc08ccb63043229fcf6f52491c2c432347e3ea1e0d6c"],
  ["CIAAW-3", "7fa2028660499256770821fcb17c9b76530c5af0f3d1500748797e8e0c1ddc99"],
  ["CIAAW-4", "62c950966e6fbd9655dcb8c294b9e9242a73101bf04350cf63938d7291cf7416"],
  ["CIAAW-5", "713c6b187846f8cc985b3915becdeb3c3c44b24ca590511f17d22e7fc34bb197"],
  ["PubChem-1", "6b778bad681bbae7124faac13a0d5a4f3f4e05002953dc29d5fba009f7fcc1cb"],
  ["PubChem-2", "87aa92c9379d441ea1beeef28acc12bfecb5e80d1b98c26f18dce938e00d16c0"],
  ["PubChem-3", "801a972620a36f4dd406f78bf7d84cc301269ca3befba5e94e1dff0c806abe4f"],
  ["PubChem-4", "92aabb5ac1c496363e3ba386958f2c42c2af0a9b82b6dc315793e6fa555abeb7"],
  ["PubChem-5", "877cf12514065ce560ae324bebbc6af528864cc6831b0833817822ee0a619b1a"],
] as const;

export async function verifiedWalkthrough(input: unknown) {
  const screens = walkthroughScreens.parse(input);
  await Promise.all(
    screens.map(async (screen, i) => {
      const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(screen),
      );
      const hex = Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
      if (hex !== walkthroughCaptures[i][1])
        throw new Error("Unexpected walkthrough capture");
    }),
  );
  return screens;
}

// The monitor can report public datasets and fixed checks only. Never accept
// free text, student identifiers, upstream error bodies, or links from a peer.
export const copper = [
  {
    question: "ताँबे का रासायनिक प्रतीक क्या है?",
    answer: "ताँबा (Copper) · रासायनिक प्रतीक Cu।",
  },
  {
    question: "इसका परमाणु क्रमांक कितना है?",
    answer: "ताँबा (Copper) · परमाणु क्रमांक 29।",
  },
] as const;
const source = z.enum(["PubChem", "CIAAW", "NIST"]);
export const tableLinks = {
  PubChem: "https://pubchem.ncbi.nlm.nih.gov/periodic-table/",
  CIAAW: "https://ciaaw.org/atomic-weights.htm",
  NIST: "https://physics.nist.gov/PhysRefData/XrayMassCoef/tab1.html",
} as const;
const ms = z.int().nonnegative();
const attempt = z.strictObject({
  source,
  at: ms,
  status: z.union([
    z.int().min(100).max(599),
    z.enum(["waiting", "timeout", "unavailable", "cancelled"]),
  ]),
  validated: z.boolean(),
});
const lookup = z.strictObject({
  started: z.iso.datetime(),
  attempts: z.array(attempt).max(5),
  elapsed: ms.nullable(),
  accepted: source.nullable(),
  retrieved: z.iso.datetime().nullable(),
  cacheHits: ms,
}).refine(row => {
  const valid = row.attempts.filter(a => a.validated);
  if (row.accepted === null)
    return row.retrieved === null && !valid.length && row.cacheHits === 0;
  return row.retrieved !== null && valid.length === 1 &&
    valid[0].source === row.accepted && valid[0].status === 200 &&
    row.attempts.at(-1) === valid[0];
}, "Publisher evidence does not match the accepted table");
const scenario = z.strictObject({
  lookup,
  symbol: z.boolean(),
  number: z.boolean(),
  followUpMs: ms.nullable(),
  complete: z.boolean(),
}).refine(
  // Historical recordings retain the cache hit even when timing is absent.
  test => (!test.symbol || test.lookup.accepted !== null) &&
    (!test.number || (test.symbol && test.lookup.cacheHits > 0)),
  "Verified answers need a validated table and a cached follow-up",
);
const recoveryCheck = z.strictObject({
  outage: lookup,
  withheld: z.boolean(),
  retry: scenario.nullable(),
  complete: z.boolean(),
}).refine(
  test => (!test.withheld || test.outage.accepted === null) &&
    (!test.retry || test.withheld) &&
    (!test.complete || !test.retry || test.retry.complete),
  "Recovery evidence does not match the outage",
);
// A fixed classroom drill has no access to the staff report or family activity.
export const classroomDemo = z.strictObject({
  enabled: z.boolean(),
  test: recoveryCheck.nullable(),
  cooldown: ms,
});
export type ClassroomDemo = z.infer<typeof classroomDemo>;
export const studySources = z.strictObject({
  state: z.enum(["ready", "disabled", "unconfigured", "disconnected"]),
  recent: z.array(lookup).max(12),
  drills: z
    .strictObject({
      single: scenario,
      double: scenario,
      recovery: recoveryCheck,
    })
    .nullable(),
  cooldown: ms,
});
export type SourceReport = z.infer<typeof studySources>;
export type Lookup = z.infer<typeof lookup>;
export type Source = z.infer<typeof source>;
export type Scenario = z.infer<typeof scenario>;
export type Recovery = NonNullable<SourceReport["drills"]>["recovery"];
