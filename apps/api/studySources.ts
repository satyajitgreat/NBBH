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
    if (
      response.status === 200 &&
      /^application\/json\b/i.test(
        response.headers.get("content-type") ?? "",
      ) &&
      Number(response.headers.get("content-length") ?? Infinity) <= 32768
    )
      return studySources.parse(await response.json());
    await response.body?.cancel();
  } catch {
    /* Missing, slow or incompatible customer process. */
  }
  return { ...empty, state: "disconnected" };
}
