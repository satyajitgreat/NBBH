import {
  copper,
  type Lookup,
  type Scenario,
  type SourceReport,
} from "../../../packages/contracts/studySources.ts";
import type { LookupObserver } from "./element-lookup.ts";
import { periodic, ciaaw } from "./elements.ts";
import { liveFact } from "./live-facts.ts";
import { publisher } from "./publishers.ts";

function row(): Lookup {
  return {
    started: new Date().toISOString(),
    attempts: [],
    elapsed: null,
    accepted: null,
    retrieved: null,
    cacheHits: 0,
  };
}

function observe(start: () => Lookup): LookupObserver {
  let latest: Lookup | undefined;
  return {
    begin() {
      const trace = start();
      const since = performance.now();
      const elapsed = () => Math.round(performance.now() - since);
      return {
        attempt(url) {
          const source =
            url === periodic ? "PubChem" : url === ciaaw ? "CIAAW" : "NIST";
          const call: Lookup["attempts"][number] = {
            source,
            at: elapsed(),
            status: "waiting",
            validated: false,
          };
          trace.attempts.push(call);
          return (status, retrieved) => {
            call.status = status;
            if (retrieved) {
              call.validated = true;
              trace.accepted = source;
              trace.retrieved = retrieved;
              latest = trace;
            }
          };
        },
        finish() {
          trace.elapsed = elapsed();
        },
      };
    },
    cached() {
      if (latest) latest.cacheHits++;
    },
  };
}

function scenario(): Scenario {
  return {
    lookup: row(),
    symbol: false,
    number: false,
    followUpMs: null,
    complete: false,
  };
}

// Each scenario gets a separate cache. No changes to global fetch, the family
// cache, active students' requests or the production publisher retry policy.
async function checkCopper(
  test: Scenario,
  double: boolean,
  send: typeof fetch,
) {
  const read = publisher(
    async (url, options) => {
      if (url === periodic || (double && url === ciaaw))
        return new Response(null, { status: 503 });
      return send(url, options);
    },
    observe(() => test.lookup),
  );
  try {
    const question = {
      grade: 8,
      lang: "hi" as const,
      question: copper[0].question,
    };
    const first = await liveFact(question, read);
    if (
      first?.source !== "live" ||
      first.lesson.explanation !== copper[0].answer
    )
      return;
    test.symbol = true;
    const before = performance.now();
    const next = await liveFact(
      { ...question, question: copper[1].question, previous: first.about },
      read,
    );
    test.followUpMs = Math.round(performance.now() - before);
    test.number =
      next?.source === "live" &&
      next.lesson.explanation === copper[1].answer &&
      next.citation.url === first.citation.url &&
      next.citation.retrievedAt === first.citation.retrievedAt;
  } finally {
    test.complete = true;
  }
}

export function createMonitor(send: typeof fetch = fetch) {
  const recent: Lookup[] = [];
  let drills: SourceReport["drills"] = null;
  let next = 0;
  const online = publisher(
    send,
    observe(() => {
      const item = row();
      recent.unshift(item);
      recent.length = Math.min(12, recent.length);
      return item;
    }),
  );
  function report(
    run = false,
    enabled = process.env.NBBH_STUDY_LIVE !== "off",
  ): SourceReport {
    const now = Date.now();
    if (!enabled)
      return { state: "disabled", recent: [], drills: null, cooldown: 0 };
    if (
      run &&
      now >= next &&
      (!drills || (drills.single.complete && drills.double.complete))
    ) {
      next = now + 30000;
      drills = { single: scenario(), double: scenario() };
      void Promise.allSettled([
        checkCopper(drills.single, false, send),
        checkCopper(drills.double, true, send),
      ]);
    }
    return {
      state: "ready",
      recent,
      drills,
      cooldown: Math.max(0, next - now),
    };
  }
  return { online, report };
}

// Next compiles the two API pages separately. Keep one bounded, in-memory
// publisher cache and monitor per server process, shared across both pages.
const host = globalThis as typeof globalThis & {
  nbbhStudyMonitor?: ReturnType<typeof createMonitor>;
};
export const monitor = (host.nbbhStudyMonitor ??= createMonitor());
