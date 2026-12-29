import { periodic, ciaaw, nist } from "./elements.ts";
import {
  elementLookup,
  PublisherError,
  type DocumentBody,
  type LookupObserver,
} from "./element-lookup.ts";
export { periodic };
const bank = "https://api.worldbank.org/v2/country";
export const countries = bank + "?format=json&per_page=400";
export const population =
  bank + "/all/indicator/SP.POP.TOTL?format=json&mrnev=1&per_page=400";
export const area =
  bank + "/all/indicator/AG.SRF.TOTL.K2?format=json&mrnev=1&per_page=400";
export const books = {
  biology: "biology-2e",
  chemistry: "chemistry-2e",
  physics: "physics",
  astronomy: "astronomy-2e",
  economics: "principles-economics-3e",
} as const;
export type Book = keyof typeof books;
export function textbook(book: Book, page: string) {
  return "https://openstax.org/books/" + books[book] + "/pages/" + page;
}

export type Publisher = (
  url: string,
  signal: AbortSignal,
) => Promise<DocumentBody>;

// Closed list of public datasets and textbook pages. Never forward a search
// string, a request header, a cookie, a model URL or a student identifier.
function format(url: string) {
  if ([periodic, countries, population, area].includes(url))
    return "application/json";
  if (url === ciaaw || url === nist) return "text/html";
  for (const book of Object.keys(books) as Book[]) {
    const base = textbook(book, "");
    if (
      url.startsWith(base) &&
      /^(?:index|[1-9]\d?-\d{1,2}-[a-z0-9-]{2,150})$/.test(
        url.slice(base.length),
      )
    )
      return "text/html";
  }
  throw Error("Unsupported source");
}

export function publisher(
  send: typeof fetch = fetch,
  observer?: LookupObserver,
): Publisher {
  // Bound memory and outbound work across peers. Cache public documents
  // only, retaining the original fetch time even on a cache hit.
  const pages = new Map<string, DocumentBody>();
  let active = 0;
  async function download(
    url: string,
    signal: AbortSignal,
  ): Promise<DocumentBody> {
    signal.throwIfAborted();
    const mime = format(url);
    if (active >= 4) throw Error("Busy");
    active++;
    try {
      const response = await send(url, {
        signal,
        redirect: "error",
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: { Accept: mime },
      });
      const isTable = url === periodic || url === ciaaw || url === nist;
      const limit = mime === "text/html" && !isTable ? 4_000_000 : 256_000;
      const reader = response.body?.getReader();
      try {
        if (response.status !== 200) throw new PublisherError(response);
        if (!reader) throw Error("Empty");
        if (
          response.redirected ||
          (response.url && response.url !== url) ||
          response.headers
            .get("content-type")
            ?.split(";")[0]
            .trim()
            .toLowerCase() !== mime ||
          Number(response.headers.get("content-length")) > limit
        )
          throw Error("Unexpected source response");
        let body = "",
          bytes = 0;
        const decoder = new TextDecoder("utf-8", { fatal: true });
        while (true) {
          signal.throwIfAborted();
          const { done, value } = await reader.read();
          if (done) break;
          if ((bytes += value.byteLength) > limit) throw Error("Too large");
          body += decoder.decode(value, { stream: true });
        }
        body += decoder.decode();
        signal.throwIfAborted();
        if (!isTable) {
          if (mime === "application/json") JSON.parse(body);
          else if (
            !body.includes("os-index-item") &&
            !body.includes('data-type="term"')
          )
            throw Error("Missing textbook content");
        }
        return { body, retrievedAt: new Date().toISOString() };
      } finally {
        await reader?.cancel().catch(() => {});
      }
    } finally {
      active--;
    }
  }
  const elements = elementLookup(download, observer);
  async function document(url: string, signal: AbortSignal) {
    if (url === periodic) return elements(signal);
    try {
      return await download(url, signal);
    } catch (error) {
      signal.throwIfAborted();
      const code = (error as { cause?: { code?: string } })?.cause?.code;
      if (code !== "EAI_AGAIN" && code !== "ECONNRESET") throw error;
      return download(url, signal);
    }
  }
  return async (url, signal) => {
    signal.throwIfAborted();
    if (url === ciaaw || url === nist)
      throw Error("Use the validated element lookup");
    const prior = pages.get(url);
    if (prior && Date.now() - Date.parse(prior.retrievedAt) < 300_000) {
      if (url === periodic) observer?.cached();
      return prior;
    }
    pages.delete(url);
    const result = await document(url, signal);
    signal.throwIfAborted();
    if (pages.size >= 12 && !pages.has(url))
      pages.delete(pages.keys().next().value!);
    pages.set(url, result);
    return result;
  };
}

export function deadline(signal?: AbortSignal, ms = 12000) {
  const timeout = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}
