import type { NextApiRequest, NextApiResponse } from "next";
import { input, teach } from "../../study/teacher";
import { monitor } from "../../study/monitor";
export const config = { api: { bodyParser: { sizeLimit: "6kb" } } };

// This pilot has its own endpoint, separate from /api/v1 and every ERP session.
const buckets = new Map<string, { until: number; count: number }>();
function allowed(address: string) {
  const now = Date.now();
  for (const [key, b] of buckets) if (now >= b.until) buckets.delete(key);
  const current = buckets.get(address);
  if (current) return ++current.count <= 30;
  if (buckets.size >= 2048) return false;
  buckets.set(address, { until: now + 60000, count: 1 });
  return true;
}
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).end();
  }
  const origin = req.headers.origin;
  if (
    !origin ||
    !req.headers.host ||
    !["http://", "https://"].some(
      (prefix) => origin === prefix + req.headers.host,
    ) ||
    (req.headers["sec-fetch-site"] &&
      req.headers["sec-fetch-site"] !== "same-origin")
  ) {
    return res.status(403).end();
  }
  if (req.headers["content-type"]?.split(";")[0].trim() !== "application/json")
    return res.status(415).end();
  if (!allowed(req.socket.remoteAddress ?? "local"))
    return res.status(429).json({ source: "busy" });
  const data = input.safeParse(req.body);
  if (!data.success) return res.status(400).end();
  const controller = new AbortController();
  const cancel = () => controller.abort();
  res.once("close", cancel);
  try {
    const answer = await teach(
      data.data,
      process.env.NBBH_TUTOR_MODEL,
      fetch,
      controller.signal,
      process.env.NBBH_STUDY_LIVE === "off" ? undefined : monitor.online,
    );
    if (!res.destroyed) return res.status(200).json(answer);
  } finally {
    res.off("close", cancel);
  }
}
