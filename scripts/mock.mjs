// Explicit development-only examples. Never imported by the server or clients.
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { routes } from "../packages/contracts/index.ts";
import { pathToFileURL } from "node:url";
export function mock() {
  if (process.env.APP_ENV !== "test" || process.env.NODE_ENV === "production")
    throw Error("Requires APP_ENV=test");
  const api = JSON.parse(fs.readFileSync("packages/contracts/openapi.yaml"));
  return createServer(async (req, res) => {
    const path = (req.url ?? "").split("?")[0];
    const route = path.startsWith("/api/v1/") ? path.slice(7) : "";
    const template = api.paths[route] ? route : Object.keys(api.paths).find(candidate => {
      if (!candidate.includes("{id}")) return false;
      const parts = route.split("/");
      const expected = candidate.split("/");
      return parts.length === expected.length && expected.every((part, i) =>
        part === "{id}" ? !!parts[i] : part === parts[i]);
    });
    const op = api.paths[template]?.[req.method.toLowerCase()];
    const send = (status, body) => {
      const requestId = req.headers["x-request-id"] || randomUUID();
      res.writeHead(status, {
        "X-Request-ID": requestId,
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-NBBH-Mode": "DEVELOPMENT-EXAMPLE",
      });
      res.end(
        JSON.stringify({
          ...body,
          ...(status >= 400 && { message: body.code, retryable: false }),
          requestId,
          serverTime: new Date().toISOString(),
        }),
      );
    };
    const sample = op?.responses?.[200]?.content?.["application/json"]?.example;
    if (!sample) return send(404, { code: "EXAMPLE_NOT_DEFINED" });
    const schema = routes[op.operationId][3];
    if (schema) {
      const chunks = [];
      let size = 0;
      try {
        for await (const part of req) {
          size += part.length;
          if (size > 16384) return send(413, { code: "TOO_LARGE" });
          chunks.push(part);
        }
        const data = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
        schema.parse(JSON.parse(data));
      } catch {
        return send(422, { code: "INVALID_INPUT" });
      }
    }
    send(200, sample);
  });
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  mock().listen(4110, "127.0.0.1", () =>
    console.log("DEVELOPMENT ONLY • stateless examples on 127.0.0.1:4110"),
  );
