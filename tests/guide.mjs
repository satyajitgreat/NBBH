import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifier,
  guideMatch,
  guestTasks,
  staffTasks,
} from "../apps/api/taskGuide.ts";
import { routes } from "../packages/contracts/index.ts";
test("every guide entry maps to a reviewed operation, grammar is complete and disjoint", () => {
  for (const [op, view, aliases] of staffTasks) {
    assert.ok(routes[op], op);
    for (const phrase of aliases.split("|"))
      assert.equal(
        guideMatch(phrase, false, [op, "controlDesk"], "A").intent,
        op,
      );
    assert.throws(() => guideMatch(view, false, [], "A"), {
      code: "FORBIDDEN",
    });
  }
  for (const [op, , aliases] of guestTasks)
    for (const phrase of aliases.split("|"))
      assert.equal(guideMatch(phrase, true, []).intent, op);
  for (const phrase of [
    "open stock and issue refund",
    "get my bill then approve",
    "my bill? company sales",
    "আমার বিল ও লাভ দেখান",
    "ऑर्डर भेजें और स्टॉक दिखाएं",
    "my bill\nstock",
    "stock 123",
    "https://example.invalid",
  ])
    for (const guest of [true, false])
      assert.throws(() => guideMatch(phrase, guest, ["stockDesk"]), {
        code: "OUT_OF_SCOPE",
      });
  assert.throws(
    () => guideMatch("orders", false, ["checkout", "queue"], "shop"),
    { code: "FORBIDDEN" },
  );
});
test("Bengali and Hindi guide responses are localized and keep separate permissions", () => {
  assert.match(guideMatch("আমার অর্ডার", true, []).target, /আগের অর্ডার খুলুন/);
  assert.match(guideMatch("कुल राशि", true, []).target, /राशि जाँचें/);
  assert.match(guideMatch("मेरा ऑर्डर", true, []).target, /अपना ऑर्डर/);
  assert.throws(() => guideMatch("পেমেন্ট সমস্যা", false, ["checkout"]), {
    code: "FORBIDDEN",
  });
  assert.throws(() => guideMatch("পরিষেবার অবস্থা", true, []), {
    code: "OUT_OF_SCOPE",
  });
});
test("counter service and administrative guide destinations respect role boundaries", () => {
  assert.equal(
    guideMatch("payout proof", false, ["lookupReturn", "refund"]).target,
    "Return",
  );
  assert.equal(
    guideMatch("payout proof", false, ["lookupReturn", "controlDesk"]).target,
    "Approvals",
  );
  assert.throws(
    () => guideMatch("opening advances", false, ["lookupReturn", "refund"]),
    { code: "FORBIDDEN" },
  );
  assert.throws(() => guideMatch("upi reconciliation", true, ["bankDesk"]), {
    code: "OUT_OF_SCOPE",
  });
});
test("private suggestions never change the reviewed action and suppress unexpected fields", async () => {
  const reply = {
    intent: "refund",
    classLabel: null,
    schoolLabel: null,
    language2: null,
    language3: null,
    itemLabel: null,
    quantity: null,
  };
  let captured;
  const model = classifier("test", async (url, opts) => {
    captured = { url, body: JSON.parse(opts.body) };
    return new Response(
      JSON.stringify({ message: { content: JSON.stringify(reply) } }),
    );
  });
  const run = () => model("exchange", "refund", ["refund", "queue"]);
  assert.equal(await run(), true);
  assert.equal(captured.url, "http://127.0.0.1:11434/api/chat");
  assert.equal(captured.body.stream, false);
  assert.ok(!JSON.stringify(captured).includes("schoolProfit"));
  const streamed = (...chunks) => classifier("test", async () =>
    new Response(new ReadableStream({ start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    }})))("exchange","refund",["refund"]);
  const payload = Buffer.from(JSON.stringify({message:{content:JSON.stringify(reply)},label:"ব".repeat(2900)}));
  assert.equal(await streamed(payload.subarray(0,4500),payload.subarray(4500)),false);
  const valid = Buffer.from(JSON.stringify({message:{content:JSON.stringify(reply)}}));
  assert.equal(await streamed(valid,Buffer.from([0xe0])),false);
  assert.equal(await streamed(valid),true);
  reply.intent = "queue";
  assert.equal(await run(), false);
  reply.intent = "refund";
  reply.command = "sale";
  assert.equal(await run(), false);
});
test("disabled, busy, oversized and failed local inference fall back without retrying a command", async () => {
  let n = 0,
    now = 0;
  const broken = classifier(
    "test",
    async () => {
      n++;
      throw Error();
    },
    () => now,
  );
  for (let i = 0; i < 5; i++)
    assert.equal(await broken("help", "HELP", ["HELP"]), false);
  assert.equal(n, 3);
  now = 61000;
  await broken("help", "HELP", ["HELP"]);
  assert.equal(n, 4);
  assert.equal(await classifier(null)("help", "HELP", ["HELP"]), false);
  const huge = classifier("test", async () => new Response("a".repeat(10000)));
  const one = huge("help", "HELP", ["HELP"]);
  assert.equal(await huge("help", "HELP", ["HELP"]), false);
  assert.equal(await one, false);
});

import { privateGuideTransport } from "../apps/api/taskGuide.ts";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
test(
  "private socket refuses redirects, bounds data, detects interruption and reopens after cooldown",
  { skip: process.platform === "win32" },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "erp-guide-")),
      socket = join(dir, "ollama.sock");
    let mode = "ok",
      clock = 0;
    const seen = [];
    const server = createServer((req, res) => {
      seen.push([req.method, req.url]);
      if (mode === "hang") return;
      if (mode === "redirect") {
        res.writeHead(307, { location: "https://example.invalid" });
        res.end();
        return;
      }
      if (mode === "large") {
        res.end("x".repeat(8193));
        return;
      }
      res.end(
        JSON.stringify({
          message: {
            content: JSON.stringify({
              intent: "refund",
              classLabel: null,
              schoolLabel: null,
              language2: null,
              language3: null,
              itemLabel: null,
              quantity: null,
            }),
          },
        }),
      );
    });
    try {
      await new Promise((resolve) => server.listen(socket, resolve));
      const classify = classifier(
        "local",
        privateGuideTransport(socket),
        () => clock,
      );
      const ask = () => classify("exchange", "refund", ["refund"]);
      assert.equal(classify.health().state, "UNTESTED");
      assert.equal(await ask(), true);
      assert.equal(classify.health().state, "AVAILABLE");
      for (mode of ["redirect", "large", "hang"]) {
        const pending = ask();
        assert.equal(classify.health().state, "BUSY");
        assert.equal(await pending, false);
      }
      assert.equal(classify.health().state, "PAUSED");
      assert.equal(await ask(), false);
      assert.equal(seen.length, 4);
      clock += 61000;
      mode = "ok";
      assert.equal(await ask(), true);
      assert.equal(classify.health().failures, 0);
      assert.equal(classify.health().accepted, 2);
      assert.equal(classify.health().attempts, 5);
      assert.ok(
        seen.every(
          ([method, path]) => method === "POST" && path === "/api/chat",
        ),
      );
      assert.equal(classifier().health().state, "DISABLED");
      assert.equal(classifier("bad/url").health().state, "CONFIGURATION_ERROR");
    } finally {
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
      await rm(dir, { recursive: true, force: true });
    }
  },
);
