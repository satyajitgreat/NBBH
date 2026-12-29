// Run independently for the alert and archive roles. Bind only to loopback,
// behind the receiver's TLS proxy. Acknowledge after durable local persistence.
import { reviewJson } from "./review-json.mjs";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { link, open, readFile, unlink, lstat, readdir } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
const sum = (data) => createHash("sha256").update(data).digest("hex");
const timestamp = z.iso.datetime({ offset: true });
const base = {
  id: z.string().regex(/^[1-9]\d{0,18}$/),
  at: timestamp,
  outcome: z.string().max(32),
  op: z.string().regex(/^[A-Za-z0-9_.-]{1,100}$/),
};
const alert = z.strictObject({
  ...base,
  outcome: z.enum(["DENIED", "INCIDENT"]),
  priority: z.enum(["HIGH", "REVIEW"]),
  attempts: z.int().nonnegative(),
  record: z.null(),
});
const archive = z.strictObject({
  ...base,
  attempts: z.null(),
  record: z.record(z.string(), z.unknown()),
});
export function envelope(raw, channel, environment) {
  const data = z
    .strictObject({
      channel: z.literal(channel),
      environment: z.literal(environment),
      event: channel === "alert" ? alert : archive,
    })
    .parse(reviewJson(new TextDecoder("utf-8", { fatal: true }).decode(raw)));
  const e = data.event;
  if (
    channel === "archive" &&
    ((typeof e.record.id !== "string" && !Number.isSafeInteger(e.record.id)) ||
      String(e.record.id) !== e.id ||
      !timestamp.safeParse(e.record.at).success ||
      Date.parse(e.record.at) !== Date.parse(e.at) ||
      e.record.op !== e.op ||
      e.record.outcome !== e.outcome)
  )
    throw Error("Record mismatch");
  if (
    channel === "alert" &&
    (e.outcome === "INCIDENT" || e.attempts >= 5) &&
    e.priority !== "HIGH"
  )
    throw Error("Priority mismatch");
  return e;
}
async function persist(directory, event, raw, digest) {
  // Event identity remains stable if a sender mistakenly changes a retry body.
  const basename = event.id + "-" + digest + ".json",
    final = join(directory, basename);
  const temporary = join(directory, "." + randomUUID() + ".pending");
  const file = await open(temporary, "wx", 0o600);
  try {
    try {
      await file.writeFile(raw);
      await file.sync();
    } finally {
      await file.close();
    }
    const index = join(directory, event.id + ".accepted");
    // Pin identity first so a conflicting retry cannot create a second body.
    // A retry after interruption between links completes the same record.
    for (const [from, to] of [
      [temporary, index],
      [index, final],
    ]) {
      try {
        await link(from, to);
      } catch (e) {
        if (
          e.code !== "EEXIST" ||
          !(await lstat(to)).isFile() ||
          sum(await readFile(to)) !== digest
        )
          throw e;
      }
    }
  } finally {
    await unlink(temporary);
  }
  const folder = await open(directory, "r");
  try {
    await folder.sync();
  } finally {
    await folder.close();
  }
}
export async function inspectInbox(directory, channel, environment) {
  const items = await readdir(directory);
  const accepted = new Set(items.filter((x) => /^[1-9]\d*\.accepted$/.test(x)));
  let high = 0;
  for (const item of items) {
    if (item.startsWith(".") && item.endsWith(".pending"))
      throw Error("Unfinished delivery");
    if (accepted.has(item)) continue;
    if (!/^\d+-[a-f0-9]{64}\.json$/.test(item))
      throw Error("Unexpected archive entry");
    const path = join(directory, item);
    if (!(await lstat(path)).isFile()) throw Error("Invalid archive entry");
    const body = await readFile(path),
      event = envelope(body, channel, environment),
      digest = sum(body);
    const key = event.id + ".accepted",
      index = join(directory, key);
    if (
      item !== event.id + "-" + digest + ".json" ||
      !accepted.has(key) ||
      !(await lstat(index)).isFile() ||
      sum(await readFile(index)) !== digest
    )
      throw Error("Archive mismatch");
    if (event.priority === "HIGH") high++;
  }
  if (items.length !== 2 * accepted.size) throw Error("Incomplete archive");
  return { channel, accepted: accepted.size, high };
}
export async function inbox({ directory, channel, environment, token }) {
  if (
    !["alert", "archive"].includes(channel) ||
    !["test", "staging", "production"].includes(environment) ||
    typeof token !== "string" ||
    !/^\S{32,512}$/.test(token)
  )
    throw Error("Invalid inbox");
  const info = await lstat(directory);
  if (
    !info.isDirectory() ||
    (info.mode & 0o077) !== 0 ||
    info.uid !== process.getuid()
  )
    throw Error("Use a private Linux directory owned by the receiver");
  const auth = Buffer.from("Bearer " + token);
  const server = createServer(
    { maxHeaderSize: 4096, requestTimeout: 10000, headersTimeout: 5000 },
    async (req, res) => {
      const finish = (status) => {
        res.writeHead(status, { "cache-control": "no-store" });
        res.end();
      };
      try {
        if (req.method !== "POST" || req.url !== "/" + channel)
          return finish(404);
        const supplied = Buffer.from(req.headers.authorization ?? "");
        if (supplied.length !== auth.length || !timingSafeEqual(supplied, auth))
          return finish(401);
        if (req.headers["content-type"] !== "application/json")
          return finish(415);
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 65536) return finish(413);
          chunks.push(chunk);
        }
        const raw = Buffer.concat(chunks),
          digest = sum(raw);
        if (req.headers["idempotency-key"] !== digest) return finish(400);
        let event;
        try {
          event = envelope(raw, channel, environment);
        } catch {
          return finish(422);
        }
        await persist(directory, event, raw, digest);
        res.setHeader("x-accepted-digest", digest);
        finish(204);
      } catch {
        finish(503);
      }
    },
  );
  server.maxConnections = 12;
  return server;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const channel = process.argv[2],
    directory = process.argv[3],
    environment = process.env.NBBH_INBOX_ENV ?? "staging";
  if (!["staging","production"].includes(environment)) throw Error("Invalid receiver environment");
  if (!["alert", "archive"].includes(channel) || !directory)
    throw Error("Supply channel and directory");
  if (process.argv[4] === "verify")
    console.log(
      JSON.stringify(await inspectInbox(directory, channel, environment)),
    );
  else {
    const token = (await readFile("/run/secrets/inbox_token", "utf8")).trim();
    const server = await inbox({ directory, channel, token, environment });
    server.listen(channel === "alert" ? 4196 : 4197, "127.0.0.1");
  }
}
