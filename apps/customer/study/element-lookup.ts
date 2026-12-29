import { setTimeout as delay } from "node:timers/promises";
import { recheckDelayMs } from "../../../packages/contracts/studyRecovery.ts";
import {
  ciaaw,
  nist,
  periodic,
  parseElements,
  type ElementSource,
  type ElementTable,
} from "./elements.ts";

export class ElementOutage extends Error {}

export class PublisherError extends Error {
  readonly status: number;
  readonly retryAt: number;
  constructor(response: Response) {
    super("Publisher HTTP " + response.status);
    this.status = response.status;
    const hint = response.headers.get("retry-after")?.trim() ?? "";
    this.retryAt = /^\d+$/.test(hint)
      ? Date.now() + Number(hint) * 1000
      : Date.parse(hint) || 0;
  }
}

export type DocumentBody = {
  body: string;
  retrievedAt: string;
  elements?: ElementTable;
};
type Read = (
  source: ElementSource,
  signal: AbortSignal,
) => Promise<DocumentBody>;

// Only public table downloads are observed. Concurrent readers share one trace.
export type LookupObserver = {
  begin: () => {
    attempt: (
      source: ElementSource,
    ) => (
      status: number | "timeout" | "cancelled" | "unavailable",
      retrieved?: string,
    ) => void;
    finish: () => void;
  };
  cached: () => void;
};

function temporary(error: unknown) {
  if (error instanceof PublisherError)
    return [408, 425, 429, 500, 502, 503, 504].includes(error.status);
  if (error instanceof DOMException && error.name === "TimeoutError")
    return true;
  const failure = error as { code?: string; cause?: { code?: string } };
  const code = failure?.cause?.code ?? failure?.code;
  return (
    !!code &&
    [
      "EAI_AGAIN",
      "ECONNRESET",
      "ETIMEDOUT",
      "ECONNREFUSED",
      "ENETUNREACH",
      "EHOSTUNREACH",
      "UND_ERR_CONNECT_TIMEOUT",
      "UND_ERR_HEADERS_TIMEOUT",
      "UND_ERR_BODY_TIMEOUT",
      "UND_ERR_SOCKET",
    ].includes(code)
  );
}

type Pending = {
  controller: AbortController;
  readers: number;
  work: Promise<DocumentBody>;
};

// Share only the public table, never a question or a result for one student.
// An individual cancellation must not disconnect other readers.
export function elementLookup(read: Read, observer?: LookupObserver) {
  let current: Pending | undefined;
  let retryAt = 0;
  async function resolve(
    signal: AbortSignal,
    trace?: ReturnType<LookupObserver["begin"]>,
  ) {
    // Don't schedule another submission for invalid records, unknown elements,
    // permanent errors or a publisher asking us to wait longer than the timer.
    let retryable = true;
    async function validated(source: ElementSource, attempt: AbortSignal) {
      const record = trace?.attempt(source);
      let received = false;
      try {
        const document = await read(source, attempt);
        received = true;
        attempt.throwIfAborted();
        const elements = parseElements(source, document.body);
        record?.(200, document.retrievedAt);
        return { ...document, elements };
      } catch (error) {
        if (
          (!attempt.aborted && !temporary(error)) ||
          (error instanceof PublisherError &&
            error.retryAt > Date.now() + recheckDelayMs)
        )
          retryable = false;
        record?.(
          signal.aborted
            ? "cancelled"
            : attempt.aborted
              ? "timeout"
              : error instanceof PublisherError
                ? error.status
                : received
                  ? 200
                  : "unavailable",
        );
        throw error;
      }
    }
    // Reserve part of the 12s question deadline for the independent sources.
    const primary = AbortSignal.any([signal, AbortSignal.timeout(6000)]);
    for (let i = 0; i < 3 && Date.now() >= retryAt; i++) {
      const attempt = AbortSignal.any([primary, AbortSignal.timeout(2200)]);
      try {
        return await validated(periodic, attempt);
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof PublisherError)
          retryAt = Math.max(retryAt, error.retryAt);
        if (
          i === 2 ||
          primary.aborted ||
          (!attempt.aborted && !temporary(error))
        )
          break;
        const wait = Math.max(
          retryAt - Date.now(),
          250 * 2 ** i + Math.floor(Math.random() * 100),
        );
        if (wait > 1000) break;
        try {
          await delay(wait, undefined, { signal: primary });
        } catch {
          signal.throwIfAborted();
          break;
        }
      }
    }
    // Only one request per alternate publisher. Unknown or inconsistent data
    // never enters the cache, and a failed primary never supplies a citation.
    for (const provider of [ciaaw, nist] as const) {
      signal.throwIfAborted();
      const attempt = AbortSignal.any([signal, AbortSignal.timeout(2750)]);
      try {
        return await validated(provider, attempt);
      } catch {
        signal.throwIfAborted();
      }
    }
    if (retryable) throw new ElementOutage("Element sources unavailable");
    throw Error("No validated element table");
  }
  return async (signal: AbortSignal) => {
    signal.throwIfAborted();
    if (!current || current.controller.signal.aborted) {
      const controller = new AbortController();
      const trace = observer?.begin();
      const work = resolve(controller.signal, trace).finally(() => {
        trace?.finish();
        if (current?.controller === controller) current = undefined;
      });
      current = { controller, work, readers: 0 };
    }
    const shared = current;
    shared.readers++;
    let stop: () => void;
    const cancelled = new Promise<never>((_, reject) => {
      stop = () => reject(signal.reason);
      signal.addEventListener("abort", stop, { once: true });
    });
    try {
      return await Promise.race([shared.work, cancelled]);
    } finally {
      signal.removeEventListener("abort", stop!);
      if (--shared.readers === 0 && current === shared)
        shared.controller.abort();
    }
  };
}
