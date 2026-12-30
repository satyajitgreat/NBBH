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
});
const scenario = z.strictObject({
  lookup,
  symbol: z.boolean(),
  number: z.boolean(),
  followUpMs: ms.nullable(),
  complete: z.boolean(),
});
const recoveryCheck = z.strictObject({
  outage: lookup,
  withheld: z.boolean(),
  retry: scenario.nullable(),
  complete: z.boolean(),
});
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
