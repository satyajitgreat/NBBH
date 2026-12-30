import {
  studySources,
  type SourceReport,
} from "../../packages/contracts/studySources.ts";

// No peer URL, session, headers, body or query from the browser is forwarded.
export async function sourceReport(run: boolean): Promise<SourceReport> {
  const key = process.env.NBBH_STUDY_MONITOR_KEY ?? "";
  const empty = { recent: [], drills: null, cooldown: 0 };
  if (!/^[0-9a-f]{64}$/.test(key)) return { ...empty, state: "unconfigured" };
  const host = process.env.CONTAINER === "yes" ? "customer" : "127.0.0.1";
  try {
    const response = await fetch("http://" + host + ":4102/api/study-sources", {
      method: run ? "POST" : "GET",
      headers: { "x-study-monitor": key, "Accept-Encoding": "identity" },
      signal: AbortSignal.timeout(2000),
      redirect: "error",
      cache: "no-store",
      credentials: "omit",
    });
    const size = response.headers.get("content-length") ?? "";
    const media = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    const encoding = response.headers.get("content-encoding")?.toLowerCase();
    if (!response.body || response.status !== 200 || media !== "application/json" ||
        (encoding && encoding !== "identity") || !/^[1-9]\d{0,4}$/.test(size) ||
        Number(size) > 32768) {
      await response.body?.cancel();
    } else {
      // Bound the bytes consumed even when the peer misstates the length.
      const bytes = new Uint8Array(Number(size));
      let offset = 0;
      for await (const part of response.body) {
        if (part.length > bytes.length - offset) throw Error("Long monitor reply");
        bytes.set(part, offset);
        offset += part.length;
      }
      if (offset === bytes.length) {
        const json = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        return studySources.parse(JSON.parse(json));
      }
    }
  } catch {
    /* Missing, slow or incompatible customer process. */
  }
  return { ...empty, state: "disconnected" };
}
