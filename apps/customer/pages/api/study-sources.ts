import type { NextApiRequest, NextApiResponse } from "next";
import { timingSafeEqual } from "node:crypto";
import { monitor } from "../../study/monitor";
import { studySources } from "../../../../packages/contracts/studySources";

export const config = { api: { bodyParser: false } };

// Internal API-to-customer link. A staff cookie never crosses into this app.
export default function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  const key = process.env.NBBH_STUDY_MONITOR_KEY ?? "";
  const given = req.headers["x-study-monitor"];
  if (
    !/^[a-f0-9]{64}$/.test(key) ||
    typeof given !== "string" ||
    !/^[a-f0-9]{64}$/.test(given) ||
    !timingSafeEqual(Buffer.from(key), Buffer.from(given)) ||
    req.headers.origin ||
    !["GET", "POST"].includes(req.method ?? "") ||
    Object.keys(req.query).length
  )
    return res.status(404).end();
  return res
    .status(200)
    .json(studySources.parse(monitor.report(req.method === "POST")));
}
