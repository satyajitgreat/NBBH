import type { NextApiRequest, NextApiResponse } from "next";
import { classroomDemo } from "../../../../packages/contracts/studySources";
import { monitor } from "../../study/monitor";

export const config = { api: { bodyParser: { sizeLimit: "128b" } } };

// No free-form questions, user details, URLs or staff session are needed.
export default function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  const run = req.method === "POST";
  if (!run && req.method !== "GET") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).end();
  }
  if (Object.keys(req.query).length) return res.status(400).end();
  const { origin, host, "sec-fetch-site": site } = req.headers;
  if (
    (site && site !== "same-origin") ||
    ((run || origin) &&
      (!host ||
        !origin ||
        !["http://" + host, "https://" + host].includes(origin)))
  )
    return res.status(403).end();
  if (run) {
    if (
      req.headers["content-type"]?.split(";")[0].trim() !== "application/json"
    )
      return res.status(415).end();
    if (
      !req.body ||
      typeof req.body !== "object" ||
      Array.isArray(req.body) ||
      Object.keys(req.body).length
    )
      return res.status(400).end();
  }
  return res.status(200).json(classroomDemo.parse(monitor.demo(run)));
}
