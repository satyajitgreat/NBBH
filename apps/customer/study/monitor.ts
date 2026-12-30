import {
  copper,
  type ClassroomDemo,
  type Lookup,
  type Recovery,
  type Scenario,
  type SourceReport,
} from "../../../packages/contracts/studySources.ts";
import { setTimeout as delay } from "node:timers/promises";
import { recheckDelayMs } from "../../../packages/contracts/studyRecovery.ts";
import type { LookupObserver } from "./element-lookup.ts";
import { periodic, ciaaw } from "./elements.ts";
import { liveFact } from "./live-facts.ts";
import { publisher, type Publisher } from "./publishers.ts";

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
function fallback(test: Scenario, double: boolean, send: typeof fetch) {
  return checkCopper(
    test,
    publisher(
      async (url, options) => {
        if (url === periodic || (double && url === ciaaw))
          return new Response(null, { status: 503 });
        return send(url, options);
      },
      observe(() => test.lookup),
    ),
  );
}

const question = {
  grade: 8,
  lang: "hi" as const,
  question: copper[0].question,
};

function emptyRecovery(): Recovery {
  return { outage: row(), withheld: false, retry: null, complete: false };
}

async function recover(test: Recovery, send: typeof fetch) {
  // Keep one publisher through both lookups. A cached failure would prevent
  // recovery, and a cached table would hide the simulated outage.
  const read = publisher(
    (url, options) =>
      test.retry
        ? send(url, options)
        : Promise.resolve(new Response(null, { status: 503 })),
    observe(() => test.retry?.lookup ?? test.outage),
  );
  try {
    const answer = await liveFact(question, read);
    const { attempts, accepted } = test.outage;
    test.withheld =
      answer?.source === "unconfirmed" &&
      answer.retry === true &&
      !("lesson" in answer) &&
      !("citation" in answer) &&
      !accepted &&
      attempts.map((a) => a.source).join() ===
        "PubChem,PubChem,PubChem,CIAAW,NIST" &&
      attempts.every((a) => a.status === 503 && !a.validated);
    if (!test.withheld) return;
    await delay(recheckDelayMs);
    test.retry = scenario();
    await checkCopper(test.retry, read);
  } finally {
    test.complete = true;
  }
}

async function checkCopper(test: Scenario, read: Publisher) {
  try {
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
  let exercise: Recovery | null = null;
  let nextExercise = 0;
  // One fixed public exercise per process. It shares neither publisher caches
  // nor the cooldown or results of admin checks and real student questions.
  function demo(
    run = false,
    enabled = process.env.NBBH_STUDY_LIVE !== "off",
  ): ClassroomDemo {
    const now = Date.now();
    if (!enabled) return { enabled, test: null, cooldown: 0 };
    if (run && now >= nextExercise && (!exercise || exercise.complete)) {
      nextExercise = now + 30000;
      exercise = emptyRecovery();
      // recover always marks the check complete, including on a rejected read.
      void recover(exercise, send).catch(() => {});
    }
    return {
      enabled,
      test: exercise,
      cooldown: Math.max(0, nextExercise - now),
    };
  }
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
      (!drills ||
        (drills.single.complete &&
          drills.double.complete &&
          drills.recovery.complete))
    ) {
      next = now + 30000;
      drills = {
        single: scenario(),
        double: scenario(),
        recovery: emptyRecovery(),
      };
      void Promise.allSettled([
        fallback(drills.single, false, send),
        fallback(drills.double, true, send),
        recover(drills.recovery, send),
      ]);
    }
    return {
      state: "ready",
      recent,
      drills,
      cooldown: Math.max(0, next - now),
    };
  }
  return { online, report, demo };
}

// Next compiles the API pages separately. Keep one bounded, in-memory
// publisher cache and monitor per server process, shared across both pages.
const host = globalThis as typeof globalThis & {
  nbbhStudyMonitor?: ReturnType<typeof createMonitor>;
};
export const monitor = (host.nbbhStudyMonitor ??= createMonitor());
