import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as offline from "../packages/offline.ts";
import * as counter from "../packages/counter-store.ts";
import * as mobile from "../packages/mobile-tools.ts";
import * as checkout from "../packages/checkout.ts";
import * as cash from "../packages/cash.ts";
import * as recovery from "../packages/checkout-recovery.ts";
import * as exchangeTender from "../packages/exchange-cash.ts";
import * as returnSupport from "../packages/counter-return.ts";
import * as signCheck from "../packages/payee-check.ts";

// Run the screen handlers without Expo, a device, a real network or a disk ledger.
const source = ts.transpileModule(readFileSync("apps/mobile/App.tsx", "utf8"), {
  fileName: "App.tsx",
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    jsx: ts.JsxEmit.React,
    target: ts.ScriptTarget.ES2022,
    esModuleInterop: true,
  },
}).outputText;
const serviceSource = ts.transpileModule(
  readFileSync("apps/mobile/CounterService.tsx", "utf8"),
  {
    fileName: "CounterService.tsx",
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.React,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  },
).outputText;
const bounded = ts.transpileModule(
  readFileSync("packages/api-client/browser.ts", "utf8"),
  {
    fileName: "browser.ts",
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;
async function phone(
  mixed = false,
  initialChanges = {},
  cached = null,
  flow = null,
) {
  const requests = [];
  let now = Date.now();
  const grant = {
    id: randomUUID(),
    state: "OPEN",
    deviceId: "QA",
    shiftId: "shift",
    locationId: "A",
    skuId: "PRIMER",
    title: "Primer",
    quantity: 4,
    remaining: 4,
    nextSequence: 1,
    pricePaise: mixed ? 0 : 10000,
    issuedAt: new Date(now - 2000).toISOString(),
    expiresAt: new Date(now + 60000).toISOString(),
  };
  if (mixed)
    grant.lines = [
      {
        pricing: { version: 2, counter: null },
        skuId: "PRIMER",
        title: "Primer",
        quantity: 2,
        remaining: 2,
        pricePaise: 10000,
      },
      {
        skuId: "MATH",
        title: "Maths",
        bagId: "BAG-1",
        recipeId: "FIVE",
        opened: false,
        quantity: 2,
        remaining: 2,
        pricePaise: 10000,
        rateBps: 1000,
      },
    ];
  let remote = { ...grant, ...initialChanges };
  const slots = [],
    refs = [],
    dialogs = [],
    saved = [],
    secure = new Map();
  let slot = 0,
    ref = 0,
    mode = "OPEN",
    active = true;
  const react = {
    createElement: (type, props, ...children) => ({
      type,
      props: props || {},
      children,
    }),
    useEffect: () => {},
    useState: (value) => {
      const i = slot++;
      if (i >= slots.length) slots.push(value);
      return [
        slots[i],
        (x) => {
          slots[i] = typeof x === "function" ? x(slots[i]) : x;
        },
      ];
    },
    useRef: (value) => (refs[ref++] ??= { current: value }),
  };
  const api = {
    call: async (op, options) => {
      requests.push({ op, options });
      if (op === "logout") return {};
      if (op === "recordClaim") {
        if (requests.filter((x) => x.op === "recordClaim").length === 1)
          throw TypeError("Network request failed");
        return { id: options.body.claimId, state: "UNVERIFIED" };
      }
      if (flow) {
        if (
          flow.service &&
          [
            "verifyPayee",
            "payeeStatus",
            "returnHistory",
            "lookupReturn",
            "myExchanges",
            "returnEligibility",
            "refund",
            "withdrawReturn",
            "completeExchange",
            "confirmReturnPayment",
          ].includes(op)
        )
          return flow.service(op, options);
        if (flow.online) {
          const product = {
            skuId: "PRIMER",
            title: "Primer",
            pricePaise: 20000,
            available: 4,
          };
          const groups = [
            {
              groupId: "G1",
              items: [{ ...product, quantity: 1, disposition: "HAND_OVER" }],
            },
          ];
          if (op === "products")
            return flow.products
              ? flow.products(options.query)
              : { items: [product] };
          if (op === "quote") {
            if (flow.lostQuote) {
              flow.lostQuote = false;
              throw TypeError("Lost price response");
            }
            if (flow.priceError)
              throw Object.assign(Error("Price refused"), flow.priceError);
            const source = options.body.groups[0].items;
            return {
              quoteId: "q",
              version: options.body.cartRevision,
              currency: "INR",
              fulfilmentMode: "IMMEDIATE",
              totalPaise: source.reduce((n, x) => n + x.quantity * 20000, 0),
              expiresAt: new Date(now + 60000).toISOString(),
              groups: [
                {
                  groupId: "G1",
                  items: source.map((x) => ({ ...product, ...x })),
                },
              ],
              ...flow.quotePatch,
            };
          }
          if (op === "command") {
            if (flow.readError)
              throw Object.assign(Error("Status unavailable"), flow.readError);
            return flow.status ?? { state: "NOT_SEEN" };
          }
          if (op === "checkout") {
            flow.persistedBeforeSend = flow.pending?.key === options.key;
            if (flow.checkoutError)
              throw Object.assign(Error("Payment refused"), flow.checkoutError);
            if (flow.swapAtCheckout)
              flow.pending = { ...flow.pending, key: "replacement" };
            const paid = {
              commandId: options.key,
              invoiceId: "i",
              invoiceNumber: "INV-1",
              receiptId: "r",
              totalPaise: 20000,
              changePaise: 30000,
              groups,
              tenders: options.body.tenders,
              paymentStatus: "PAID",
              fulfilmentStatus: "FULFILLED",
              ...flow.receiptPatch,
            };
            flow.paid = paid;
            if (flow.dropPaid) throw TypeError("Network request failed");
            return paid;
          }
        }
        if (op === "allocateOffline") {
          if (flow.unclear) throw Object.assign(Error("Unconfirmed"), flow.unclear);
          if (flow.refused) {
            flow.refused = false;
            throw Object.assign(Error("Stock conflict"), {
              status: 409,
              code: "STOCK_CONFLICT",
            });
          }
          if (flow.stalled) {
            if (!options.signal) throw Error("No deadline");
            return new Promise((_, reject) =>
              options.signal.addEventListener(
                "abort",
                () => reject(Error("Timeout")),
                { once: true },
              ),
            );
          }
          if (flow.lost) {
            flow.lost = false;
            throw TypeError("Network request failed");
          }
          const created = structuredClone(grant);
          if (flow.swappedAtIssue) created.lines[0].skuId = "DIFFERENT";
          return created;
        }
        if (op === "offlineStatus") {
          if (
            !requests.some((x) => x.op === "allocateOffline") ||
            flow.closed ||
            flow.stalled
          )
            return { grant: null };
          if (flow.lostRead) {
            flow.lostRead = false;
            throw TypeError("Network request failed");
          }
          const active = structuredClone({ ...grant, ...flow.changed });
          if (flow.partialStatus) return {};
          if (flow.swappedAtIssue || flow.swappedAtRead) active.lines[0].skuId = "DIFFERENT";
          if (flow.changedBag) active.lines[1].bagId = "OTHER-BAG";
          if (flow.repriced) active.lines[1].pricePaise += 100;
          if (flow.sold) {
            active.nextSequence += 1;
            active.remaining--;
            active.lines[0].remaining--;
          }
          return { grant: active };
        }
      }
      if (op === "login")
        return {
          userId: "demo",
          token: "local",
          role: "CASHIER",
          locations: ["A"],
          activeShiftId: flow?.newShift ?? "shift",
          deviceId: "QA",
        };
      if (op === "offlineStatus") {
        if (cached) throw new TypeError("Network request failed");
        if (remote.denied)
          throw Object.assign(Error("Assignment denied"), { status: 403 });
        return { grant: structuredClone(remote) };
      }
      if (op === "deviceCheck") return { active };
      if (op === "counterMode") return { mode };
      if (op === "updates")
        return { items: [], nextCursor: null, resetRequired: false };
      throw Error("Unexpected operation " + op);
    },
  };
  const db = {
    getFirstAsync: async (query) =>
      flow?.failedPendingRead && query.includes("from pending") ? Promise.reject(Error("Storage offline")) :
      query.includes("from pending") &&
      flow?.online &&
      (flow.pending || flow.raw !== undefined)
        ? { request: flow.raw ?? JSON.stringify(flow.pending) }
        : query.includes("cipher_version")
          ? { version: 1 }
          : cached && query.includes("from offline where")
            ? { book: JSON.stringify(cached) }
            : null,
    execAsync: async () => {},
    withTransactionAsync: async (work) => {
      const original = flow.pending;
      try { await work(); }
      catch (error) { flow.pending = original; throw error; }
    },
    runAsync: async (sql, _owner, book, third, fourth) => {
      if (sql.startsWith("update pending set request=")) {
        if (third !== JSON.stringify(flow.pending)) return { changes: 0 };
        flow.pending = JSON.parse(_owner);
        return { changes: 1 };
      }
      if (sql === counter.recordReturn) {
        if (flow.failReturn) throw Error("Interrupted return");
        flow.returned = { key: book, reason: third, amount: fourth };
        return { changes: 1 };
      }
      if (flow?.online && sql.startsWith("insert into pending")) {
        if (flow.serviceSaveFails) throw Error("Device full");
        assert.ok(!flow.pending);
        flow.pending = JSON.parse(book);
        if (flow.lostInsert) {
          flow.failedPendingRead = flow.lostInsert === "unreadable";
          throw Error("Insert reply lost");
        }
        return { changes: 1 };
      }
      if (flow?.online && sql.startsWith("delete from pending")) {
        if (
          sql.includes("request=?") &&
          book !== (flow.raw ?? JSON.stringify(flow.pending))
        )
          return { changes: 0 };
        flow.pending = null;
        return { changes: 1 };
      }
      assert.equal(sql, counter.writeLedger);
      if (flow?.lostSave) {
        flow.lostSave = false;
        throw Error("Interrupted device write");
      }
      saved.push(JSON.parse(book));
    },
  };
  const browser = {};
  runInNewContext(bounded, {
    exports: browser,
    require: (key) => {
      assert.equal(key, "./index.ts");
      return api;
    },
    AbortController,
    clearTimeout,
    setTimeout: (fn, ms) => setTimeout(fn, flow?.stalled ? 8 : ms),
  });
  const deps = {
    react,
    "react-native": {
      Button: "NativeButton",
      TextInput: "TextInput",
      Text: "Text",
      View: "View",
      Alert: {
        alert: (title, message, buttons) =>
          dialogs.push({ title, message, buttons }),
      },
    },
    "expo-secure-store": {
      canUseBiometricAuthentication: () => true,
      getItemAsync: async (k) => secure.get(k) ?? null,
      setItemAsync: async (k, v) => secure.set(k, v),
      deleteItemAsync: async (k) => secure.delete(k),
    },
    "expo-crypto": {
      randomUUID,
      getRandomBytesAsync: async (n) => new Uint8Array(n),
    },
    "expo-sqlite": {
      defaultDatabaseDirectory: "/test/sqlite",
      openDatabaseAsync: async () => db,
    },
    "expo-file-system": {
      File: class {
        constructor(directory, name) {
          assert.equal(directory, "file:///test/sqlite");
          this.exists = name === "nbbh.db" && secure.get("counter_storage") === "ready";
          this.size = this.exists ? 4096 : 0;
        }
      },
    },
    "expo-print": {},
    "expo-sharing": {},
    "./Scan": {},
    "./CounterService": {},
    "../../packages/exchange-cash": exchangeTender,
    "../../packages/counter-return": returnSupport,
    "../../packages/payee-check": signCheck,
    "../../packages/api-client": api,
    "../../packages/api-client/browser": browser,
    "../../packages/mobile-tools": mobile,
    "../../packages/checkout": checkout,
    "../../packages/cash": cash,
    "../../packages/checkout-recovery": recovery,
    "../../packages/offline": offline,
    "../../packages/counter-store": counter,
  };
  if (flow?.service) {
    runInNewContext(serviceSource, {
      exports: deps["./CounterService"],
      performance: { now: () => flow.tick ?? 0 },
      require: (key) => {
        assert.ok(Object.hasOwn(deps, key), key);
        return deps[key];
      },
      Date: class extends Date {
        static now() {
          return now;
        }
      },
    });
  }
  const exports = {};
  runInNewContext(source, {
    exports,
    require: (key) => {
      assert.ok(Object.hasOwn(deps, key), key);
      return deps[key];
    },
    __DEV__: true,
    process: { env: {} },
    Date: class extends Date {
      static now() {
        return now;
      }
    },
    setTimeout,
    clearTimeout,
    AbortController,
  });
  const expand = (x) => {
    if (x.type?.name === "Counter" ||
        (flow?.service && x.type === deps["./CounterService"].CounterService))
      return x.type(x.props);
    return x;
  };
  function screen() {
    slot = 0;
    ref = 0;
    function content(x) {
      if (typeof x === "string" || typeof x === "number") return String(x);
      if (!x || typeof x !== "object") return "";
      if (Array.isArray(x)) return x.map(content).join("");
      x = expand(x);
      return content(x.children);
    }
    return content(exports.default());
  }
  const find = (label) => {
    slot = 0;
    ref = 0;
    function visit(x) {
      if (!x || typeof x !== "object") return;
      x = expand(x);
      const names = [
        x.props?.text,
        x.props?.label,
        x.props?.name,
        x.props?.title,
        x.props?.accessibilityLabel,
      ];
      if (
        label instanceof RegExp
          ? names.some((s) => s && label.test(s))
          : names.includes(label)
      )
        return x.props;
      for (const item of Array.isArray(x) ? x : (x.children ?? [])) {
        const found = visit(item);
        if (found) return found;
      }
    }
    const control = visit(exports.default());
    assert.ok(control, "Expected mobile control " + label);
    return control;
  };
  await find("Staff ID").set("demo");
  await find("Sign in").press();
  assert.equal(saved.length, flow ? 0 : 1);
  const initial = saved.pop();
  const record = () => find("Record offline sale").press();
  const tender = () => find("Offline cash received (₹)");
  return {
    saved,
    requests,
    initial,
    replace: (patch) => {
      remote = { ...remote, ...patch };
    },
    dialogs,
    record,
    tender,
    find,
    screen,
    secure,
    expire: () => {
      now += 61000;
    },
    pause: () => {
      mode = "HOLD";
    },
    revoke: () => {
      active = false;
    },
  };
}
const render = () => new Promise((resolve) => setImmediate(resolve));
test("The phone refuses to prompt on insufficient tender, invalid quantity, expired or paused stock", async () => {
  const p = await phone();
  p.tender().set("99.99");
  await p.record();
  assert.equal(
    p.dialogs.length,
    0,
    "Do not ask for handover on an underpayment",
  );
  p.find("Offline quantity").set("5");
  p.tender().set("500");
  await p.record();
  assert.equal(p.dialogs.length, 0);
  p.find("Offline quantity").set("1");
  p.tender().set("500");
  p.pause();
  await p.record();
  assert.equal(p.dialogs.length, 0);
  const other = await phone();
  other.tender().set("500");
  other.expire();
  await other.record();
  assert.equal(other.dialogs.length, 0);
  assert.deepEqual(p.saved, []);
  assert.deepEqual(other.saved, []);
});
test("Reserved loose savings appear before handover and a fractional tender never prompts", async () => {
  const p = await phone(true, {lines: [{
    skuId: "PRIMER", title: "Primer", quantity: 4, remaining: 4, pricePaise: 10000,
    pricing: {version: 2, counter: {id: "Sale", kind: "PERCENT", value: 1000, minimumPaise: 0}},
  }]});
  p.find(/Loose · PRIMER Primer/).set("1");
  p.tender().set("100.01");
  await p.record();
  assert.equal(p.dialogs.length, 0);
  assert.equal(p.saved.length, 0);
  p.tender().set("100");
  const recording = p.record();
  await render();
  assert.equal(p.dialogs.length, 1);
  assert.match(p.dialogs[0].message, /Due ₹90.00.*Loose savings ₹10.00/);
  assert.match(p.dialogs[0].message, /Change ₹10.00/);
  p.dialogs[0].buttons.at(-1).onPress();
  await recording;
  assert.equal(p.saved[0].pending[0].totalPaise, 9000);
});

test("Quantity edits and successful scans invalidate the cash entered", async () => {
  const p = await phone();
  p.tender().set("500");
  p.find("Offline quantity").set("2");
  assert.equal(p.tender().value, "");
  const mixed = await phone(true);
  mixed.tender().set("500");
  mixed.find("Scan allocated SKU or bag").onCode("BAG-1");
  assert.equal(mixed.tender().value, "");
  mixed.tender().set("500");
  const recording = mixed.record();
  await render();
  assert.equal(mixed.dialogs.length, 1);
  assert.match(mixed.dialogs[0].message, /₹180.00/);
  assert.match(mixed.dialogs[0].message, /₹20.00/);
  assert.match(mixed.dialogs[0].message, /Change ₹320.00/);
  mixed.dialogs[0].buttons.at(-1).onPress();
  await recording;
  assert.equal(mixed.saved[0].pending[0].totalPaise, 18000);
});
test("Only one confirmation is active, cancellation preserves stock and ₹500 less ₹200 gives ₹300", async () => {
  const p = await phone();
  p.find("Offline quantity").set("2");
  p.tender().set("500");
  const first = p.record();
  const duplicate = p.record();
  await render();
  assert.equal(p.dialogs.length, 1);
  const dialog = p.dialogs[0];
  assert.match(dialog.message, /Change ₹300.00/);
  dialog.buttons[0].onPress();
  await Promise.all([first, duplicate]);
  assert.deepEqual(p.saved, []);
  assert.equal(p.secure.has("offline_cursor"), false);
  const second = p.record();
  await render();
  p.dialogs.at(-1).buttons.at(-1).onPress();
  await second;
  assert.equal(p.saved.length, 1);
  assert.equal(p.saved[0].pending.length, 1);
  assert.equal(p.saved[0].pending[0].tenderPaise, 50000);
  assert.equal(p.saved[0].pending[0].totalPaise, 20000);
  assert.equal(p.saved[0].grant.remaining, 2);
  assert.equal(p.tender().value, "");
});
test("A lease expiring while the confirmation is open cannot enqueue a sale", async () => {
  const p = await phone();
  p.tender().set("500");
  const action = p.record();
  await render();
  assert.equal(p.dialogs.length, 1);
  p.expire();
  p.dialogs[0].buttons.at(-1).onPress();
  await action;
  assert.deepEqual(p.saved, []);
  assert.equal(p.secure.has("offline_cursor"), false);
});

test("A device revoked during confirmation keeps the stock for review without adding a receipt", async () => {
  const p = await phone();
  p.tender().set("500");
  const action = p.record();
  await render();
  p.revoke();
  p.dialogs[0].buttons.at(-1).onPress();
  await action;
  assert.equal(p.secure.has("offline_cursor"), false);
  assert.equal(p.saved.length, 1);
  assert.equal(p.saved[0].grant.state, "QUARANTINED");
  assert.equal(p.saved[0].grant.remaining, 4);
  assert.equal(p.saved[0].pending.length, 0);
});

test("Restart is valid only for the displayed grant, title, issue time and assignment", async () => {
  for (const change of [
    { id: randomUUID() },
    { title: "Other title" },
    { issuedAt: new Date(0).toISOString() },
    { deviceId: "OTHER" },
    { shiftId: "other" },
    { locationId: "B" },
    { state: "QUARANTINED" },
    { denied: true },
  ]) {
    const p = await phone();
    const enable = () =>
      p.find("Enable biometric restart on this phone").press();
    await enable();
    assert.equal(
      JSON.parse(p.secure.get("offline_restart")).grantId,
      p.initial.grant.id,
    );
    assert.equal(JSON.parse(p.secure.get("offline_cursor")).sequence, 1);
    p.replace(change);
    await enable();
    assert.equal(
      p.secure.has("offline_cursor"),
      false,
      "Changed allocation must not enable the old restart",
    );
    assert.equal(p.secure.has("offline_restart"), false);
    assert.equal(p.saved.at(-1).grant.state, "QUARANTINED");
    assert.equal(p.saved.at(-1).grant.id, p.initial.grant.id);
    assert.throws(() => p.find("Record offline sale"));
  }
});
test("A replacement allocation cannot discard local sales during restart enrolment", async () => {
  const p = await phone();
  p.tender().set("100");
  const sale = p.record();
  await render();
  p.dialogs[0].buttons.at(-1).onPress();
  await sale;
  const prior = p.saved.at(-1);
  assert.equal(prior.pending.length, 1);
  await p.find("Enable biometric restart on this phone").press();
  assert.equal(JSON.parse(p.secure.get("offline_cursor")).sequence, 2);
  p.replace({ id: randomUUID() });
  await p.find("Enable biometric restart on this phone").press();
  assert.equal(p.secure.has("offline_cursor"), false);
  assert.deepEqual(p.saved.at(-1).pending, prior.pending);
  assert.equal(p.saved.at(-1).grant.remaining, 3);
  assert.equal(p.saved.at(-1).grant.state, "QUARANTINED");
});
test("A fresh sign-in cannot sell a grant for a different shift, school or device", async () => {
  for (const mismatch of [
    { shiftId: "other" },
    { locationId: "B" },
    { deviceId: "other" },
  ]) {
    const p = await phone(false, mismatch);
    assert.equal(p.initial.grant.state, "QUARANTINED");
    assert.throws(() => p.find("Record offline sale"));
    assert.throws(() => p.find("Enable biometric restart on this phone"));
  }
});
test("A lost status connection cannot activate a corrupt saved cash receipt", async () => {
  const clean = await phone();
  const local = offline.prepareCash(
    clean.initial,
    2,
    50000,
    Date.now(),
    randomUUID(),
  );
  const valid = await phone(false, {}, local);
  assert.equal(valid.initial.grant.state, "OPEN");
  assert.equal(valid.initial.grant.remaining, 2);
  const invalid = JSON.parse(JSON.stringify(local));
  invalid.pending[0].totalPaise = 1;
  const blocked = await phone(false, {}, invalid);
  assert.equal(blocked.initial.grant.state, "QUARANTINED");
  assert.deepEqual(blocked.initial.pending, invalid.pending);
  assert.equal(blocked.initial.grant.remaining, 2);
  assert.throws(() => blocked.find("Record offline sale"));
});
test("A damaged line list remains available for recovery without rendering it as a receipt", async () => {
  const clean = await phone();
  const local = offline.prepareCash(
    clean.initial,
    2,
    50000,
    Date.now(),
    randomUUID(),
  );
  local.pending[0].quantities = [1, 1];
  const p = await phone(false, {}, local);
  assert.equal(p.initial.grant.state, "QUARANTINED");
  assert.deepEqual(p.initial.pending, local.pending);
  p.find("Sign out");
  assert.throws(
    () => p.find("Sync offline receipts"),
    /Expected mobile control/,
  );
});
async function reservation(flow = {}) {
  const p = await phone(true, {}, null, flow);
  const add = (sku = "PRIMER", quantity = "2", bag = false) => {
    p.find("SKU or sealed bag ID").set(sku);
    if (!bag) p.find("Loose copies").set(quantity);
    p.find(bag ? "Add sealed bag" : "Add loose product").press();
  };
  add();
  add("BAG-1", null, true);
  return { ...p, add, submit: () => p.find("Reserve offline stock").press() };
}
test("A lost reservation reply retries the frozen body and key and uses only current remaining stock", async () => {
  const p = await reservation({ lost: true, sold: true });
  await p.submit();
  assert.equal(p.saved.length, 0);
  assert.throws(() => p.find("Add loose product"));
  assert.throws(() => p.find("Record offline sale"));
  await p.find("Retry this reservation").press();
  const writes = p.requests.filter((x) => x.op === "allocateOffline");
  assert.equal(writes.length, 2);
  assert.match(writes[0].options.key, /^[0-9a-f-]{36}$/);
  assert.equal(writes[0].options.key, writes[1].options.key);
  for (const w of writes)
    assert.deepEqual(structuredClone(w.options.body), {
      shiftId: "shift",
      pricingVersion: 2,
      loose: [{ skuId: "PRIMER", quantity: 2 }],
      bagIds: ["BAG-1"],
    });
  assert.equal(p.saved.length, 1);
  assert.equal(p.saved[0].grant.remaining, 3);
  assert.equal(p.saved[0].grant.lines[0].remaining, 1);
  assert.equal(p.saved[0].grant.nextSequence, 2);
  assert.ok(p.requests.every((x) => x.options.signal instanceof AbortSignal));
  p.find("Record offline sale");
});
test("A confirmed reservation only checks status after an interrupted read or device save", async () => {
  for (const flow of [{ lostRead: true }, { lostSave: true }]) {
    const p = await reservation(flow);
    await p.submit();
    assert.equal(p.saved.length, 0);
    assert.throws(() => p.find("Record offline sale"));
    await p.find("Check reserved stock").press();
    assert.equal(
      p.requests.filter((x) => x.op === "allocateOffline").length,
      1,
    );
    assert.equal(p.saved.length, 1);
    p.find("Record offline sale");
  }
});
test("A closed or reassigned reservation cannot reopen on the strength of the original reply", async () => {
  for (const flow of [
    { swappedAtIssue: true },
    { swappedAtRead: true },
    { changedBag: true },
    { repriced: true },
    { closed: true },
    { changed: { id: randomUUID() } },
    { changed: { deviceId: "another" } },
    { changed: { shiftId: "other" } },
    { changed: { locationId: "other" } },
  ]) {
    const p = await reservation(flow);
    await p.submit();
    assert.equal(
      p.saved.some((x) => x.grant.state === "OPEN"),
      false,
    );
    assert.throws(() => p.find("Record offline sale"));
    assert.throws(() => p.find("Enable biometric restart on this phone"));
  }
});
test("A partial allocation reply keeps the original reservation through a status-only retry", async () => {
  const flow = { partialStatus: true };
  const p = await reservation(flow);
  await p.submit();
  assert.equal(p.saved.length, 0);
  flow.partialStatus = false;
  await p.find("Check reserved stock").press();
  assert.equal(p.requests.filter(x => x.op === "allocateOffline").length, 1);
  p.find("Record offline sale");
});
test("An ambiguous reservation error cannot release the original key", async () => {
  for (const unclear of [{status:409, code:"KEY_REUSED"}, {status:409, code:"STOCK_CONFLICT", retryable:true}]) {
    const flow = { unclear };
    const p = await reservation(flow);
    await p.submit();
    assert.throws(() => p.find("Add loose product"));
    flow.unclear = null;
    await p.find("Retry this reservation").press();
    const writes = p.requests.filter(x => x.op === "allocateOffline");
    assert.equal(writes.length, 2);
    assert.equal(writes[0].options.key, writes[1].options.key);
    p.find("Record offline sale");
  }
});
test("A definite stock refusal allows a changed draft and a new reservation key", async () => {
  const p = await reservation({ refused: true });
  await p.submit();
  assert.equal(p.saved.length, 0);
  p.find("Remove 2 × PRIMER").press();
  p.add("PRIMER", "1");
  await p.submit();
  const writes = p.requests.filter((x) => x.op === "allocateOffline");
  assert.equal(writes.length, 2);
  assert.notEqual(writes[0].options.key, writes[1].options.key);
  assert.equal(writes[1].options.body.loose[0].quantity, 1);
});
test("A stalled reservation releases the counter on the shared deadline and sign-out clears the draft", async () => {
  const p = await reservation({ stalled: true });
  await p.submit();
  const write = p.requests.find((x) => x.op === "allocateOffline");
  assert.equal(write.options.signal?.aborted, true);
  p.find("Retry this reservation");
  await p.find("Sign out").press();
  await p.find("Sign in").press();
  assert.throws(() => p.find("Retry this reservation"));
  assert.throws(() => p.find("Remove 2 × PRIMER"));
  p.find("Reserve offline stock");
});
test("Outsize reservations do not consume a network command", async () => {
  const p = await reservation();
  p.add("OTHER", "99");
  await p.submit();
  assert.equal(
    p.requests.some((x) => x.op === "allocateOffline"),
    false,
  );
});
const referenceField = "12-digit UPI transaction number",
  claimField = "Claimed amount (₹)";
function details(p, reference = "000123456789") {
  p.find(referenceField).set(reference);
  p.find(claimField).set("234.10");
}
const report = (p) => p.find("Report unverified UPI").press();
test("UPI draft and earlier cash cannot pass to the next counter sign-in", async () => {
  const p = await phone();
  p.tender().set("500");
  details(p);
  await p.find("Sign out").press();
  p.find("Staff ID").set("next cashier");
  await p.find("Sign in").press();
  assert.equal(p.find(referenceField).value, "");
  assert.equal(p.find(claimField).value, "");
  assert.equal(p.tender().value, "");
});
test("Unsubmitted UPI details block a second collection and an unnoticed stock return", async () => {
  const p = await phone();
  p.tender().set("500");
  details(p);
  assert.equal(p.tender().value, "");
  p.tender().set("500");
  const cash = p.record();
  await render();
  p.dialogs.at(-1)?.buttons[0].onPress?.();
  await cash;
  assert.equal(p.dialogs.length, 0);
  p.find("Count unused copies, including zero").set("4");
  await p.find("Confirm count and close allocation").press();
  assert.equal(
    p.requests.some((x) => x.op === "returnOffline"),
    false,
  );
  assert.deepEqual(p.saved, []);
});
test("An unverified UPI prompt validates first, masks the reference and serializes confirmation", async () => {
  const p = await phone();
  details(p, "123");
  const invalid = report(p);
  await render();
  p.dialogs.at(-1)?.buttons[0].onPress?.();
  await invalid;
  assert.equal(p.dialogs.length, 0);
  details(p);
  const action = report(p);
  await render();
  const second = report(p);
  await render();
  assert.equal(p.dialogs.length, 1);
  const modal = p.dialogs[0];
  assert.ok(
    modal.message.includes("6789") && modal.message.includes("₹234.10"),
  );
  assert.equal(modal.message.includes("000123456789"), false);
  modal.buttons.at(-1).onPress();
  await Promise.all([action, second]);
  assert.equal(p.saved.length, 1);
  const saved = p.saved[0];
  assert.deepEqual(saved.grant, p.initial.grant);
  assert.deepEqual(saved.pending, []);
  assert.equal(saved.claims.length, 1);
  assert.equal(saved.claims[0].amountPaise, 23410);
  assert.equal(saved.claims[0].noHandover, true);
  assert.equal(p.find(referenceField).value, "");
  details(p);
  await report(p);
  assert.equal(p.dialogs.length, 1);
});
test("Cancelled, expired or revoked UPI confirmations do not save a payment report", async () => {
  for (const end of ["cancel", "expire", "revoke"]) {
    const p = await phone();
    details(p);
    const action = report(p);
    await render();
    if (end !== "cancel") p[end]();
    await p.dialogs[0].buttons.at(end === "cancel" ? 0 : -1).onPress?.();
    await action;
    assert.equal(
      p.saved.some((x) => x.claims?.length),
      false,
    );
    if (end === "revoke")
      assert.equal(p.saved.at(-1).grant.state, "QUARANTINED");
    else assert.deepEqual(p.saved, []);
  }
});
test("An interrupted UPI upload preserves the same ID and reports no payment or handover", async () => {
  const p = await phone();
  details(p);
  const action = report(p);
  await render();
  await p.dialogs[0].buttons.at(-1).onPress();
  await action;
  const saved = p.saved[0];
  assert.equal(saved.claims.length, 1);
  const send = () => p.find("Upload payment reports").press();
  await send();
  assert.equal(p.saved.length, 1);
  await send();
  assert.deepEqual(p.saved.at(-1).claims, []);
  assert.deepEqual(p.saved.at(-1).grant, p.initial.grant);
  assert.deepEqual(p.saved.at(-1).pending, []);
  const posts = p.requests.filter((x) => x.op === "recordClaim");
  assert.equal(posts.length, 2);
  for (const post of posts) {
    assert.equal(post.options.key, saved.claims[0].claimId);
    assert.deepEqual(structuredClone(post.options.body), saved.claims[0]);
  }
});
test("An unreadable UPI reference is retained for review and cannot crash the counter or upload", async () => {
  const clean = await phone();
  const local = offline.queueClaim(
    clean.initial,
    "000123456789",
    23410,
    Date.now(),
    randomUUID(),
  );
  local.claims[0].reference = 123;
  const p = await phone(false, {}, local);
  assert.deepEqual(p.initial.claims, local.claims);
  assert.equal(p.initial.grant.state, "QUARANTINED");
  p.find("Sign out");
  assert.throws(
    () => p.find("Upload payment reports"),
    /Expected mobile control/,
  );
  assert.throws(() => p.find("Record offline sale"), /Expected mobile control/);
});
const onlineConfirm = "Confirm cash and handover";
async function onlineCounter(flow = {}) {
  flow.online = true;
  const p = await phone(false, {}, null, flow);
  p.find("SKU or title").set("PRIMER");
  await p.find("Search").press();
  p.find(/Primer · ₹200\.00 · 4 available/).press();
  await p.find("Review sale").press();
  const collect = (v) => p.find("Cash received (₹)").set(v);
  return {
    ...p,
    flow,
    collect,
    confirm: () => p.find(onlineConfirm).press(),
    posts: () => p.requests.filter((x) => x.op === "checkout"),
  };
}
test("Connected cash rejects invalid, insufficient and oversized tender before asking for handover", async () => {
  const p = await onlineCounter();
  for (const input of [
    "",
    "199.99",
    "200.01",
    "200.001",
    "1e3",
    "-500",
    "10000000000.01",
  ]) {
    p.collect(input);
    const action = p.confirm();
    await render();
    p.dialogs.at(-1)?.buttons[0].onPress?.();
    await action;
    assert.equal(p.dialogs.length, 0, input);
  }
  assert.equal(p.flow.pending, undefined);
  assert.equal(p.posts().length, 0);
});
test("Connected cash is confirmed once with ₹300 change and saved before the original checkout", async () => {
  const p = await onlineCounter();
  p.collect("500");
  const first = p.confirm();
  await render();
  const second = p.confirm();
  await render();
  assert.equal(p.dialogs.length, 1);
  const dialog = p.dialogs[0];
  for (const value of ["₹200.00", "₹500.00", "₹300.00"])
    assert.ok(dialog.message.includes(value), value);
  assert.equal(p.posts().length, 0);
  await dialog.buttons.at(-1).onPress();
  await Promise.all([first, second]);
  assert.equal(p.flow.persistedBeforeSend, true);
  assert.equal(p.posts().length, 1);
  assert.equal(p.posts()[0].options.body.tenders[0].amountPaise, 50000);
  assert.equal(p.flow.pending, null);
  p.find("Print receipt copy");
});
test("Connected cash checks expiry again after confirmation and keeps the unpaid cart", async () => {
  const p = await onlineCounter();
  p.collect("500");
  const action = p.confirm();
  await render();
  p.expire();
  await p.dialogs[0].buttons.at(-1).onPress();
  await action;
  assert.equal(p.posts().length, 0);
  assert.equal(p.flow.pending, undefined);
  p.find("Review sale");
  await p.find("Review sale").press();
  assert.equal(p.find("Cash received (₹)").value, "");
});
test("Connected cash cancellation, a service stop and an already expired quote produce no payment", async () => {
  for (const scenario of ["cancel", "pause", "expire"]) {
    const p = await onlineCounter();
    p.collect("500");
    if (scenario === "expire") p.expire();
    const action = p.confirm();
    await render();
    if (scenario === "pause") p.pause();
    if (scenario === "expire") assert.equal(p.dialogs.length, 0);
    else
      await p.dialogs[0].buttons.at(scenario === "cancel" ? 0 : -1).onPress?.();
    await action;
    assert.equal(p.posts().length, 0);
    assert.equal(p.flow.pending, undefined);
    if (scenario === "cancel")
      assert.equal(p.find("Cash received (₹)").value, "500");
  }
});
async function payOnPhone(flow = {}) {
  const p = await onlineCounter(flow);
  p.collect("500");
  const action = p.confirm();
  await render();
  p.dialogs[0].buttons.at(-1).onPress();
  await action;
  return p;
}
const recover = (p) => p.find("Recover original sale").press();
test("Lost storage acknowledgement preserves the cash instruction before any checkout", async () => {
  for (const lostInsert of ["saved", "unreadable"]) {
    const p = await payOnPhone({lostInsert});
    assert.equal(p.posts().length, 0);
    assert.throws(() => p.find(onlineConfirm));
    const key = p.flow.pending.key;
    if (lostInsert === "unreadable") {
      assert.throws(() => p.find("Recover original sale"));
      p.flow.failedPendingRead = false;
      await reenter(p);
    }
    await recover(p);
    assert.deepEqual(p.posts().map(x => x.options.key), [key]);
    assert.equal(p.flow.pending, null);
  }
});
async function confirmReturned(p, cancel = false) {
  const action = p.find("Confirm cash returned").press();
  await render();
  p.dialogs.at(-1).buttons.at(cancel ? 0 : -1).onPress();
  await action;
}
async function reenter(p) {
  await p.find("Sign out").press();
  p.find("Staff ID").set("demo");
  await p.find("Sign in").press();
}
test("Mobile recovery after a definite rejection restores the unpaid cart and original intent", async () => {
  const flow = { checkoutError: { status: 503, code: "UNAVAILABLE" } };
  const p = await payOnPhone(flow);
  const original = structuredClone(flow.pending);
  assert.equal(p.posts().length, 1);
  await reenter(p);
  flow.checkoutError = { status: 409, code: "QUOTE_EXPIRED" };
  await recover(p);
  assert.equal(p.posts().length, 2);
  assert.ok(p.posts().every((x) => x.options.key === original.key));
  assert.equal(flow.pending.refusal, "QUOTE_EXPIRED");
  await reenter(p);
  assert.throws(() => p.find("Review sale"));
  await confirmReturned(p, true);
  assert.ok(flow.pending);
  flow.failReturn = true;
  await confirmReturned(p);
  assert.equal(flow.pending.refusal, "QUOTE_EXPIRED");
  assert.equal(flow.returned, undefined);
  flow.failReturn = false;
  await confirmReturned(p);
  assert.deepEqual(flow.returned, { key: original.key, reason: "QUOTE_EXPIRED", amount: 50000 });
  assert.equal(flow.pending, null);
  assert.throws(() => p.find("Recover original sale"));
  await p.find("Review sale").press();
  assert.equal(p.find("Cash received (₹)").value, "");
  const quote = p.requests.filter((x) => x.op === "quote").at(-1).options.body;
  assert.equal(quote.saleIntentId, original.body.saleIntentId);
  assert.equal(quote.cartRevision, original.version + 1);
  assert.deepEqual(structuredClone(quote.groups[0].items), [
    { skuId: "PRIMER", quantity: 1, disposition: "HAND_OVER" },
  ]);
});
test("Mobile recovery reads the original receipt after a lost reply without a second checkout", async () => {
  const flow = { dropPaid: true };
  const p = await payOnPhone(flow);
  const key = flow.pending.key;
  assert.equal(flow.pending.totalPaise, 20000);
  assert.deepEqual(flow.pending.lines, [
    { skuId: "PRIMER", title: "Primer", quantity: 1 },
  ]);
  await reenter(p);
  flow.status = { state: "SUCCEEDED", result: flow.paid };
  await recover(p);
  assert.equal(p.posts().length, 1);
  assert.equal(p.posts()[0].options.key, key);
  assert.equal(p.posts()[0].options.lines, undefined);
  assert.equal(flow.pending, null);
  p.find("Print receipt copy");
});
test("Mobile recovery keeps ambiguous status, read errors and conflicting checkout requests", async () => {
  for (const state of [
    { state: "SUCCEEDED" },
    { state: "PENDING" },
    { state: "NOT_SEEN", result: {} },
    { state: "UNKNOWN", result: {} },
  ]) {
    const flow = { status: state };
    const p = await payOnPhone(flow);
    assert.equal(p.posts().length, 0);
    assert.ok(flow.pending?.key);
    p.find("Recover original sale");
    assert.throws(() => p.find("Print receipt copy"));
  }
  for (const cause of [
    { status: 409, code: "ALREADY_POSTED" },
    { status: 403, code: "FORBIDDEN" },
    { status: 409, code: "KEY_REUSED" },
    { status: 500, code: "QUOTE_EXPIRED" },
  ]) {
    const flow = { checkoutError: cause };
    const p = await payOnPhone(flow);
    const before = structuredClone(flow.pending);
    assert.ok(before?.key);
    flow.readError = { status: 409, code: "STOCK_CONFLICT" };
    await recover(p);
    assert.deepEqual(flow.pending, before);
    assert.equal(p.posts().length, 1);
  }
});
test("Mobile recovery refuses an unrelated, incomplete or arithmetically inconsistent receipt", async () => {
  for (const change of [
    { commandId: "other" },
    { paymentStatus: "PENDING" },
    { fulfilmentStatus: "RESERVED" },
    { receiptId: "" },
    { invoiceId: null },
    { tenders: [{ kind: "CASH", amountPaise: 49999 }] },
    { changePaise: 29999 },
    { totalPaise: 21000, changePaise: 29000 },
    { groups: [{ groupId: "G1", items: [{
      skuId: "PRIMER", title: "Primer", quantity: 1, pricePaise: 21000,
      discountPaise: 1000, netPaise: 20000, disposition: "HAND_OVER",
    }] }] },
    { groups: [] },
    {
      groups: [
        {
          groupId: "G1",
          items: [
            {
              skuId: "OTHER",
              title: "Other",
              quantity: 1,
              pricePaise: 20000,
              disposition: "HAND_OVER",
            },
          ],
        },
      ],
    },
    {
      groups: [
        {
          groupId: "G1",
          items: [
            {
              skuId: "PRIMER",
              title: "Primer",
              quantity: 2,
              pricePaise: 10000,
              disposition: "HAND_OVER",
            },
          ],
        },
      ],
    },
    {
      groups: [
        {
          groupId: "G1",
          items: [
            {
              skuId: "PRIMER",
              title: "Primer",
              quantity: 1,
              pricePaise: 19000,
              disposition: "HAND_OVER",
            },
          ],
        },
      ],
    },
  ]) {
    const flow = { receiptPatch: change };
    const p = await payOnPhone(flow);
    assert.ok(flow.pending?.key, JSON.stringify(change));
    p.find("Recover original sale");
    assert.throws(() => p.find("Print receipt copy"));
  }
});
test("Mobile recovery checks the exact stored request before posting or clearing a receipt", async () => {
  const flow = { swapAtCheckout: true };
  const p = await payOnPhone(flow);
  assert.equal(flow.pending?.key, "replacement");
  assert.throws(() => p.find("Print receipt copy"));
  await recover(p);
  assert.equal(p.posts().length, 1);
  assert.equal(flow.pending?.key, "replacement");
});
test("Mobile recovery blocks malformed records while earlier valid requests still work", async () => {
  const prior = {
    key: "old",
    version: 1,
    body: {
      saleIntentId: "sale",
      quoteId: "q",
      shiftId: "shift",
      handoverConfirmed: true,
      tenders: [{ kind: "CASH", amountPaise: 50000 }],
    },
  };
  for (const raw of [
    "null",
    "{",
    "{}",
    JSON.stringify({
      ...prior,
      body: { ...prior.body, handoverConfirmed: false },
    }),
    JSON.stringify({ ...prior, totalPaise: 20000, lines: [] }),
    JSON.stringify({ ...prior, key: ".." }),
    JSON.stringify({ ...prior, body: { ...prior.body, saleIntentId: "." } }),
    JSON.stringify({ ...prior, quotedGroups: [] }),
  ]) {
    const flow = { online: true, raw };
    const p = await phone(false, {}, null, flow);
    p.find("Sign out");
    assert.throws(() => p.find("Search"));
    assert.throws(() => p.find("Recover original sale"));
    assert.equal(
      p.requests.some((x) => x.op === "checkout"),
      false,
    );
    assert.equal(flow.raw, raw);
  }
  const flow = {
    online: true,
    pending: { ...prior, query: { unexpected: "local data" } },
  };
  const p = await phone(false, {}, null, flow);
  await recover(p);
  const post = p.requests.find((x) => x.op === "checkout");
  assert.equal(post.options.query, undefined);
  assert.equal(post.options.key, "old");
  assert.equal(flow.pending, null);
  p.find("Print receipt copy");
});
test("Mobile recovery reads status but cannot post a payment for a different shift", async () => {
  const flow = { dropPaid: true };
  const p = await payOnPhone(flow);
  flow.newShift = "different";
  await reenter(p);
  const original = structuredClone(flow.pending);
  await recover(p);
  assert.equal(p.posts().length, 1);
  assert.deepEqual(flow.pending, original);
  flow.status = { state: "SUCCEEDED", result: flow.paid };
  await recover(p);
  assert.equal(flow.pending, null);
  p.find("Print receipt copy");
});
const stocked = (skuId, available = 3, title = "Reader") => ({
  skuId,
  title,
  pricePaise: 20000,
  available,
  barcode: null,
});
async function catalogue(products) {
  const flow = { online: true, products };
  const p = await phone(false, {}, null, flow);
  const set = (value) => p.find("SKU or title").set(value);
  const search = async (q) => {
    set(q);
    await p.find("Search").press();
  };
  return {
    ...p,
    set,
    search,
    scan: (code) => p.find("Scan product barcode").onCode(code),
  };
}
test("Phone camera accepts a compact ISBN for a hyphenated catalogue entry", async () => {
  const p = await catalogue(async () => ({
    items:[{...stocked("BK3"), barcode:"978-0-306-40615-7"}], nextCursor:null,
  }));
  await p.scan("9780306406157");
  await render();
  p.find(/Add BK3 .*Reader/).press();
  p.find("Remove BK3");
});
test("Phone catalogue clears earlier candidates and refuses a late response after editing", async () => {
  let release;
  const p = await catalogue(async ({ q }) => {
    if (q === "missing") throw Error("No connection");
    if (q === "slow") await new Promise((resolve) => (release = resolve));
    return { items: [stocked("R1")], nextCursor: "50" };
  });
  await p.search("reader");
  p.find(/Reader · ₹200/);
  p.set("newer");
  assert.throws(() => p.find(/Reader · ₹200/));
  await p.search("missing");
  assert.throws(() => p.find(/Reader · ₹200/));
  const old = p.search("slow");
  await render();
  p.set("another");
  release();
  await old;
  assert.throws(() => p.find(/Reader · ₹200/));
  assert.throws(() => p.find("More products"));
  const data = p.requests.filter((r) => r.op === "products").at(-1);
  assert.equal(data.options.signal.aborted, true);
});
test("Phone catalogue retries the same cursor after failure and keeps only the requested page", async () => {
  const log = [];
  const p = await catalogue(async ({ q, cursor }) => {
    log.push([q, cursor ?? ""]);
    if (cursor === "50" && log.length === 2) throw Error("Lost page");
    return {
      items: [
        stocked(
          cursor ? "R51" : "R01",
          3,
          cursor ? "Last reader" : "First reader",
        ),
      ],
      nextCursor: cursor ? null : "50",
    };
  });
  await p.search("  reader  ");
  p.find(/First reader/);
  await p.find("More products").press();
  p.find(/First reader/);
  await p.find("More products").press();
  p.find(/Last reader/);
  assert.throws(() => p.find(/First reader/));
  assert.throws(() => p.find("More products"));
  await p.find("Previous products").press();
  p.find(/First reader/);
  assert.throws(() => p.find(/Last reader/));
  assert.deepEqual(log, [
    ["reader", ""],
    ["reader", "50"],
    ["reader", "50"],
    ["reader", ""],
  ]);
});
test("Phone catalogue differentiates identical titles and limits additions to current stock", async () => {
  const p = await catalogue(async () => ({
    items: [
      stocked("A", 0, "Identical"),
      stocked("B", 2, "Identical"),
      stocked("C", 1, "Identical"),
    ],
    nextCursor: null,
  }));
  await p.search("Identical");
  assert.throws(() => p.find(/Identical · ₹200\.00 · 0 available/));
  const item = p.find(/Add B · Identical/);
  p.find(/Add C · Identical/);
  item.press();
  item.press();
  item.press();
  assert.throws(() => p.find(/Add B · Identical/));
  p.find(/Add C · Identical/).press();
  p.find("Remove C").press();
  await p.find("Review sale").press();
  const items = p.requests.find((r) => r.op === "quote").options.body.groups[0]
    .items;
  assert.deepEqual(structuredClone(items), [
    { skuId: "B", quantity: 2, disposition: "HAND_OVER" },
  ]);
});
test("Phone catalogue blocks an ambiguous barcode and fuzzy matches on scan but accepts one exact title", async () => {
  const p = await catalogue(async ({ q }) => ({
    items:
      q === "X"
        ? [stocked("X"), { ...stocked("Y"), barcode: "X" }]
        : q === "F"
          ? [{ ...stocked("F"), suggestion: true }]
          : [{ ...stocked("M"), barcode: "12345" }],
    nextCursor: null,
  }));
  await p.scan("X");
  await render();
  assert.throws(() => p.find(/Reader · ₹200/));
  await p.scan("F");
  await render();
  assert.throws(() => p.find(/Reader · ₹200/));
  await p.scan("12345");
  await render();
  p.find(/Add M · Reader/).press();
  p.find("Remove M");
});
test("Phone catalogue caps a group at 100 different titles across three pages", async () => {
  const p = await catalogue(async ({ cursor }) => ({
    items: Array.from({ length: 50 }, (_, i) =>
      stocked("B" + (Number(cursor ?? 0) + i), 1),
    ),
    nextCursor: cursor === "100" ? null : String(Number(cursor ?? 0) + 50),
  }));
  await p.search("Reader");
  for (let i = 0; i < 100; i++) {
    if (i === 50) await p.find("More products").press();
    p.find(new RegExp("^Add B" + i + " ·")).press();
  }
  await p.find("More products").press();
  assert.throws(() => p.find(/Add B100 ·/));
  p.find("Remove B0").press();
  p.find(/Add B100 ·/).press();
  await p.find("Review sale").press();
  const lines = p.requests.find((x) => x.op === "quote").options.body.groups[0]
    .items;
  assert.equal(lines.length, 100);
  assert.ok(lines.some((x) => x.skuId === "B100"));
  assert.ok(!lines.some((x) => x.skuId === "B0"));
});
test("Mobile price review recovers one lost reply with the original key, intent and version", async () => {
  const p = await onlineCounter({ lostQuote: true });
  assert.throws(() => p.find("Cash received (₹)"));
  assert.throws(() => p.find("Remove PRIMER"));
  assert.throws(() => p.find("Search"));
  await p.find("Retry price review").press();
  const quotes = p.requests.filter((x) => x.op === "quote");
  assert.equal(quotes.length, 2);
  assert.ok(quotes[0].options.key);
  assert.equal(quotes[0].options.key, quotes[1].options.key);
  assert.deepEqual(quotes[0].options.body, quotes[1].options.body);
  assert.equal(p.find("Cash received (₹)").value, "");
  assert.equal(p.posts().length, 0);
  p.collect("500");
  p.find("Edit").press();
  await p.find("Review sale").press();
  const revised = p.requests.filter((x) => x.op === "quote").at(-1);
  assert.notEqual(revised.options.key, quotes[0].options.key);
  assert.equal(
    revised.options.body.saleIntentId,
    quotes[0].options.body.saleIntentId,
  );
  assert.equal(revised.options.body.cartRevision, 2);
  assert.equal(p.find("Cash received (₹)").value, "");
});
test("Mobile price review of a refused payment preserves the revised request through a second interruption", async () => {
  const p = await payOnPhone({
    checkoutError: { status: 409, code: "QUOTE_CHANGED" },
  });
  await confirmReturned(p);
  p.flow.lostQuote = true;
  await p.find("Review sale").press();
  await p.find("Retry price review").press();
  const [initial, a, b] = p.requests
    .filter((x) => x.op === "quote")
    .map((x) => x.options);
  assert.equal(a.body.saleIntentId, initial.body.saleIntentId);
  assert.equal(a.body.cartRevision, 2);
  assert.equal(a.key, b.key);
  assert.notEqual(initial.key, a.key);
  assert.deepEqual(a.body, b.body);
  assert.equal(p.find("Cash received (₹)").value, "");
  assert.equal(p.posts().length, 1);
});
test("Mobile price review rejects mismatched lines, unknown currency, totals and revision before taking cash", async () => {
  for (const patch of [
    { quoteId: "" },
    { currency: "USD" },
    { fulfilmentMode: "SEPARATE" },
    { version: 2 },
    { totalPaise: 22000 },
    { groups: [] },
    {
      groups: [
        {
          groupId: "G1",
          items: [
            {
              skuId: "OTHER",
              title: "Primer",
              quantity: 1,
              pricePaise: 20000,
              disposition: "HAND_OVER",
            },
          ],
        },
      ],
    },
  ]) {
    const p = await onlineCounter({ quotePatch: patch });
    assert.throws(() => p.find("Cash received (₹)"));
    assert.throws(() => p.find(onlineConfirm));
    assert.equal(p.posts().length, 0);
  }
});
test("Mobile price review handles an expired replay, a definite stock refusal and a new sign-in", async () => {
  const p = await onlineCounter({ lostQuote: true });
  p.flow.quotePatch = { expiresAt: new Date(0).toISOString() };
  await p.find("Retry price review").press();
  assert.throws(() => p.find("Cash received (₹)"));
  p.flow.quotePatch = {};
  await p.find("Review sale").press();
  assert.equal(
    p.requests.filter((x) => x.op === "quote").at(-1).options.body.cartRevision,
    2,
  );
  p.find("Cash received (₹)");
  const other = await onlineCounter({
    priceError: { status: 409, code: "STOCK_CONFLICT" },
  });
  other.find("Remove PRIMER");
  assert.throws(() => other.find("Retry price review"));
  const last = await onlineCounter({ lostQuote: true });
  await reenter(last);
  last.find("Search");
  assert.throws(() => last.find("Retry price review"));
});

const serviceRecover = "Recover return or exchange";
const openService = "Check UPI sign, return or exchange";
const loadService = "Refresh returns and exchanges";
const serviceOps = [
  "refund",
  "withdrawReturn",
  "confirmReturnPayment",
  "completeExchange",
];
async function servicePhone(flow = {}) {
  const invoice = randomUUID(),
    receipt = randomUUID(),
    id = randomUUID(),
    key = randomUUID();
  const differencePaise = flow.due ?? 20000;
  const row = {
    id,
    invoice,
    receipt,
    version: 2,
    sku: "PRIMER",
    qty: 1,
    refundPaise: 30000,
    state: flow.state ?? "AUTHORIZED",
    replacement: "MATH",
    approved: true,
    replacementInvoice: null,
    replacementReceipt: null,
    expires: new Date(Date.now() + 60000).toISOString(),
    differencePaise,
    replacementPaise: 30000 + differencePaise,
  };
  const issued = {
    id,
    state: "EXCHANGED",
    invoiceId: randomUUID(),
    receiptId: randomUUID(),
    differencePaise,
    ...(differencePaise > 0
      ? { cashReceivedPaise: 50000, changePaise: 50000 - differencePaise }
      : differencePaise < 0
        ? { payoutReference: "PAYOUT-1" }
        : {}),
  };
  const history = () => ({ items: [row] });
  flow.online = true;
  flow.service = async (op, options) => {
    if (op === "payeeStatus") {
      if (flow.signReadError) throw Error("Cannot read merchant");
      return (
        flow.payee ?? { status: "UNCONFIGURED", proposal: null, label: null }
      );
    }
    if (op === "verifyPayee") {
      if (flow.signWriteError) throw Error("Verification interrupted");
      return flow.signReply;
    }
    if (op === "returnEligibility") {
      if (flow.delayedEligibility) await flow.delayedEligibility;
      return {
        invoiceId: invoice,
        items: [
          {
            skuId: "PRIMER",
            issued: 2,
            returned: 0,
            pending: false,
            remainingPaise: 60000,
          },
        ],
        ...flow.eligibility,
      };
    }
    if (op === "myExchanges") {
      if (flow.failExchangeRead) throw Error("Exchange list unavailable");
      return { ...history(), serverTime: flow.serverTime };
    }
    if (op === "returnHistory" || op === "lookupReturn") {
      if (flow.failHistory) throw Error("History unavailable");
      if (op === "lookupReturn" && flow.emptyLookup) return { items: [] };
      return history();
    }
    if (serviceOps.includes(op)) {
      flow.durable = !!options.key && options.key === flow.pending?.key;
      if (flow.failWrite)
        throw Object.assign(Error("Request failed"), flow.failWrite);
      if (flow.replaced) flow.pending = { ...flow.pending, key: randomUUID() };
      if (flow.reply) return flow.reply;
      if (op === "withdrawReturn") return { id, state: "WITHDRAWN" };
      if (op === "confirmReturnPayment") return { id, version: 2 };
      if (op === "refund") return { id: key, version: 1, refundPaise: 30000 };
      return issued;
    }
    throw Error("Unexpected service request");
  };
  const p = await phone(false, {}, null, flow);
  const taps = (label) => p.find(label).onPress();
  const fill = (name, value) => p.find(name).onChangeText(value);
  const approve = async (label) => {
    const n = p.dialogs.length;
    const action = taps(label);
    await render();
    assert.equal(p.dialogs.length, n + 1);
    await p.dialogs.at(-1).buttons.at(-1).onPress();
    await action;
  };
  const exchange = async () => {
    if (differencePaise > 0) fill("Exchange cash received in rupees", "500");
    if (differencePaise < 0) fill("Exchange payout reference", "payout-1");
    await approve(/Finish exchange/);
  };
  const open = async () => {
    await taps(openService);
    await render();
    await taps(loadService);
  };
  if (!flow.pending && !flow.raw) await open();
  return {
    ...p,
    flow,
    open,
    fill,
    taps,
    approve,
    exchange,
    issued,
    row,
    invoice,
    receipt,
    id,
    posts: () => p.requests.filter((x) => serviceOps.includes(x.op)),
    retry: () => p.find(serviceRecover).press(),
  };
}
test("Mobile service preserves a lost exchange across sign-out and verifies the saved receipt without another handover", async () => {
  const p = await servicePhone({ failWrite: {} });
  await p.exchange();
  assert.ok(p.flow.durable);
  assert.equal(p.posts().length, 1);
  const key = p.flow.pending.key;
  assert.match(p.screen(), /Do not.*again/i);
  assert.throws(() => p.find(/Finish exchange/));
  assert.throws(() => p.find("Search"));
  await reenter(p);
  p.flow.status = { state: "SUCCEEDED", result: p.issued };
  await p.retry();
  assert.equal(p.flow.pending, null);
  assert.equal(p.posts().length, 1);
  assert.equal(
    p.requests.filter((x) => x.op === "command").at(-1).options.id,
    key,
  );
  assert.ok(p.screen().includes(p.issued.invoiceId));
  assert.ok(p.screen().includes(p.issued.receiptId));
  assert.match(p.screen(), /Change ₹300\.00/);
  p.find("Back to counter").press();
  p.find("Search");
});
test("Mobile service retries the same cheaper replacement and verifies normalized payout proof", async () => {
  const p = await servicePhone({ due: -10000, failWrite: {} });
  await p.exchange();
  assert.ok(p.flow.durable);
  const saved = structuredClone(p.flow.pending);
  p.flow.status = { state: "NOT_SEEN" };
  delete p.flow.failWrite;
  await p.retry();
  assert.equal(p.posts().length, 2);
  for (const x of p.posts()) {
    assert.equal(x.options.key, saved.key);
    assert.equal(x.options.version, 2);
    assert.equal(x.options.id, p.id);
    assert.equal(x.options.body.payoutReference, "payout-1");
    assert.equal(x.options.body.cashReceivedPaise, undefined);
  }
  assert.equal(p.flow.pending, null);
  assert.match(p.screen(), /PAYOUT-1/);
});
test("Mobile service does not trust wrong exchange proof, identity, tender, change or malformed command status", async () => {
  const p = await servicePhone({ failWrite: {} });
  await p.exchange();
  assert.ok(p.flow.durable);
  const saved = structuredClone(p.flow.pending);
  for (const patch of [
    { id: randomUUID() },
    { invoiceId: "" },
    { receiptId: null },
    { state: "AUTHORIZED" },
    { differencePaise: 0 },
    { cashReceivedPaise: 40000 },
    { changePaise: 0 },
    { payoutReference: "SPURIOUS" },
  ]) {
    p.flow.status = { state: "SUCCEEDED", result: { ...p.issued, ...patch } };
    await p.retry();
    assert.deepEqual(p.flow.pending, saved);
  }
  for (const status of [
    { state: "NOT_SEEN", result: {} },
    { state: "QUEUED" },
    {},
  ]) {
    p.flow.status = status;
    await p.retry();
    assert.deepEqual(p.flow.pending, saved);
  }
  assert.equal(p.posts().length, 1);
});
test("Mobile service refuses a changed shift, an unknown refusal or a changed recovery row", async () => {
  const p = await servicePhone({
    failWrite: { status: 403, code: "FORBIDDEN" },
  });
  await p.exchange();
  assert.ok(p.flow.pending);
  p.flow.newShift = "other";
  await reenter(p);
  await p.retry();
  assert.equal(p.posts().length, 1);
  assert.ok(p.flow.pending);
  p.flow.newShift = "shift";
  await reenter(p);
  p.flow.pending.key = randomUUID();
  await p.retry();
  assert.equal(p.posts().length, 1);
  const q = await servicePhone({ replaced: true });
  await q.exchange();
  assert.ok(q.flow.pending);
  assert.doesNotMatch(q.screen(), /Replacement invoice/);
  q.find(serviceRecover);
});
test("Mobile service releases a definite refusal and closes stale controls without refreshing a completed exchange", async () => {
  const p = await servicePhone({
    failWrite: { status: 409, code: "APPROVAL_INVALID" },
  });
  await p.exchange();
  assert.ok(p.flow.durable);
  assert.equal(p.flow.pending, null);
  assert.throws(() => p.find(/Finish exchange/));
  assert.match(p.screen(), /refused/i);
  const q = await servicePhone({ due: 0 });
  q.flow.failExchangeRead = true;
  await q.exchange();
  assert.ok(q.flow.durable);
  assert.equal(q.flow.pending, null);
  assert.ok(q.screen().includes(q.issued.receiptId));
  assert.throws(() => q.find(/Finish exchange/));
  assert.equal(q.requests.filter((x) => x.op === "myExchanges").length, 1);
});
test("Mobile service does not submit before storage succeeds or replay an unrelated command", async () => {
  const p = await servicePhone({ serviceSaveFails: true });
  await p.exchange();
  assert.equal(p.posts().length, 0);
  const q = await servicePhone({ failWrite: {} });
  await q.exchange();
  assert.ok(q.flow.pending);
  const before = structuredClone(q.flow.pending);
  for (const patch of [
    { op: "tradeConfirm" },
    { version: 1 },
    { body: { verified: true, differencePaise: 1 } },
    { key: "" },
    { shiftId: "" },
    { base: "https://invalid.example" },
  ]) {
    q.flow.pending = { ...before, ...patch };
    await reenter(q);
    assert.throws(() => q.find(serviceRecover));
    assert.throws(() => q.find("Search"));
    assert.equal(q.posts().length, 1);
  }
});
test("Mobile service saves payout evidence, withdrawals and new returns before sending each action", async () => {
  const p = await servicePhone({ state: "POSTED", failWrite: {} });
  p.fill("Completed payout reference for " + p.id, "PAYOUT-2");
  await p.approve("Record completed payout");
  assert.ok(p.flow.durable);
  p.flow.status = { state: "SUCCEEDED", result: { id: p.id, version: 1 } };
  await p.retry();
  assert.ok(p.flow.pending);
  p.flow.status.result.version = 2;
  await p.retry();
  assert.equal(p.flow.pending, null);
  assert.match(p.screen(), /PAYOUT-2/);
  assert.equal(p.posts().length, 1);
  const q = await servicePhone({ state: "REVIEW" });
  q.fill("Withdrawal reason", "Family kept its copy");
  await q.approve("Withdraw request");
  assert.ok(q.flow.durable);
  assert.equal(q.flow.pending, null);
  assert.match(q.screen(), /withdrawn/i);
  assert.equal(q.posts()[0].options.version, 1);
  const r = await servicePhone();
  r.fill("Invoice ID", r.invoice);
  r.fill("Receipt ID", r.receipt);
  await r.taps("Look up issued titles");
  await r.taps(/PRIMER · 2 left/);
  r.fill("Quantity", "1");
  r.fill("Reason", "Damaged book");
  await r.taps("Request independent approval");
  assert.ok(r.flow.durable);
  assert.equal(r.flow.pending, null);
  assert.match(r.screen(), /independent approval/i);
});

test("Mobile exchange removes stale actions after either history read fails", async () => {
  for (const fault of ["failExchangeRead", "failHistory"]) {
    const p = await servicePhone();
    p.fill("Exchange cash received in rupees", "500");
    p.flow[fault] = true;
    await p.taps(loadService);
    assert.throws(() => p.find(/Finish exchange/), fault);
    assert.throws(() => p.find("Withdraw request"), fault);
    assert.match(p.screen(), /Refresh.*before.*handover/i);
    p.flow[fault] = false;
    await p.taps(loadService);
    p.find(/Finish exchange/);
    assert.equal(p.posts().length, 0);
  }
});
test("Mobile exchange drafts stay with their original quote, including payout evidence", async () => {
  const cash = "Exchange cash received in rupees", proof = "Exchange payout reference";
  const p = await servicePhone();
  p.fill(cash, "500");
  await p.taps(loadService);
  assert.equal(p.find(cash).value, "500");
  p.row.version++;
  await p.taps(loadService);
  assert.equal(p.find(cash).value, "");
  assert.equal(p.find(/Finish exchange/).disabled, true);
  p.fill(cash, "500");
  p.row.differencePaise = -10000;
  p.row.replacementPaise = 20000;
  await p.taps(loadService);
  assert.equal(p.find(proof).value, "");
  assert.equal(p.find(/Finish exchange/).disabled, true);
  p.fill(proof, "SLIP-2");
  p.row.expires = new Date(Date.now() + 120000).toISOString();
  await p.taps(loadService);
  assert.equal(p.find(proof).value, "");
  assert.equal(p.posts().length, 0);
});
test("Mobile exchange exact lookup and edits cannot display another family's payout or handover", async () => {
  const p = await servicePhone({ emptyLookup: true });
  const label = "Exact receipt, invoice, return ID or payout reference";
  p.fill(label, "NO-SUCH-SLIP");
  assert.throws(() => p.find(/Finish exchange/));
  await p.taps("Find historical refund");
  assert.match(p.screen(), /NO-SUCH-SLIP · 0/);
  assert.ok(!p.screen().includes(p.id));
  assert.throws(() => p.find(/Finish exchange/));
  p.flow.emptyLookup = false;
  p.fill(label, p.receipt);
  await p.taps("Find historical refund");
  p.find(/Finish exchange/);
  p.fill(label, "OTHER");
  assert.throws(() => p.find(/Finish exchange/));
  assert.ok(!p.screen().includes(p.id));
  await p.taps(loadService);
  assert.equal(p.find(label).value, "");
});
test("Mobile exchange expiration uses server time, rejects broken amounts and leaves posted receipts readable", async () => {
  const p = await servicePhone();
  p.flow.serverTime = p.row.expires;
  await p.taps(loadService);
  assert.throws(() => p.find(/Finish exchange/));
  assert.match(p.screen(), /Exchange quote expired/);
  p.row.replacementInvoice = p.issued.invoiceId;
  p.row.replacementReceipt = p.issued.receiptId;
  await p.taps(loadService);
  assert.ok(p.screen().includes(p.issued.receiptId));
  const q = await servicePhone();
  q.row.differencePaise = 0;
  await q.taps(loadService);
  assert.throws(() => q.find(/Finish exchange/));
  assert.equal(q.posts().length, 0);
});
test("Mobile exchange confirms one invoice once and rechecks the quote after a delay", async () => {
  const p = await servicePhone();
  p.fill("Exchange cash received in rupees", "500");
  const first = p.taps(/Finish exchange/);
  const second = p.taps(/Finish exchange/);
  await render();
  assert.equal(p.dialogs.length, 1);
  assert.ok(p.dialogs[0].message.includes(p.invoice));
  assert.ok(p.dialogs[0].message.includes("MATH"));
  p.expire();
  await p.dialogs[0].buttons.at(-1).onPress();
  await Promise.all([first, second]);
  assert.equal(p.posts().length, 0);
  assert.equal(p.flow.pending, undefined);
  assert.throws(() => p.find(/Finish exchange/));
});
test("Mobile exchange cancellation and clock movement never authorize stale goods", async () => {
  const p = await servicePhone({ due: 0 });
  const action = p.taps(/Finish exchange/);
  await render();
  p.dialogs.at(-1).buttons[0].onPress?.();
  await action;
  assert.equal(p.posts().length, 0);
  const old = p.find(/Finish exchange/);
  p.flow.tick = 66000;
  await old.onPress();
  assert.equal(p.dialogs.length, 1);
  assert.equal(p.posts().length, 0);
  assert.throws(() => p.find(/Finish exchange/));
});

test("Mobile sign verification drops a stale verified label and address on failure or proposal change", async () => {
  const payee = {
    proposal: randomUUID(),
    label: "School books",
    status: "VERIFIED",
  };
  const p = await servicePhone({ payee });
  assert.match(p.screen(), /VERIFIED/);
  p.fill("Address on sign", "first@test");
  p.flow.signReadError = true;
  await p.taps("Refresh sign status");
  assert.doesNotMatch(p.screen(), /VERIFIED/);
  assert.match(p.screen(), /Sign check unavailable/);
  assert.throws(() => p.find("Verify merchant"));
  p.flow.signReadError = false;
  p.flow.payee = {
    ...payee,
    proposal: randomUUID(),
    label: "New sign",
    status: "CHECK_REQUIRED",
  };
  await p.taps("Refresh sign status");
  assert.equal(p.find("Address on sign").value, "");
  p.fill("Address on sign", "upi://pay?pa=wrong@test");
  assert.equal(p.find("Verify merchant").disabled, true);
  p.fill("Address on sign", "NewBook@TEST");
  assert.equal(p.find("Verify merchant").disabled, false);
  p.flow.signReply = { ...payee, status: "VERIFIED" };
  await p.taps("Verify merchant");
  assert.doesNotMatch(p.screen(), /VERIFIED/);
  assert.match(p.screen(), /Sign check unavailable/);
  assert.equal(p.flow.pending, undefined);
});
test("Mobile sign uncertainty cannot reuse an earlier success and a blocked sign has no verification action", async () => {
  const payee = { proposal: randomUUID(), label: "Local", status: "VERIFIED" };
  const p = await servicePhone({ payee, signWriteError: true });
  p.fill("Address on sign", "school@test");
  await p.taps("Verify merchant");
  assert.doesNotMatch(p.screen(), /VERIFIED/);
  await p.taps("Refresh sign status");
  assert.doesNotMatch(p.screen(), /VERIFIED/);
  assert.equal(p.find("Address on sign").value, "");
  p.flow.signWriteError = false;
  p.flow.signReply = { ...payee, status: "BLOCKED" };
  p.fill("Address on sign", "wrong@test");
  await p.taps("Verify merchant");
  assert.match(p.screen(), /BLOCKED/);
  assert.throws(() => p.find("Verify merchant"));
  assert.equal(p.requests.filter((r) => r.op === "verifyPayee").length, 2);
  assert.equal(p.posts().length, 0);
  assert.equal(JSON.stringify([...p.secure]).includes("wrong@test"), false);
});

async function lookupPhone(p) {
  p.fill("Invoice ID", p.invoice);
  p.fill("Receipt ID", p.receipt);
  await p.taps("Look up issued titles");
}
test("Mobile intake rejects unrelated eligibility, duplicate book rows and invalid quantities at source", async () => {
  const p = await servicePhone({ eligibility: { invoiceId: randomUUID() } });
  await lookupPhone(p);
  assert.throws(() => p.find(/PRIMER ·/));
  assert.match(p.screen(), /original invoice/i);
  const row = {
    skuId: "PRIMER",
    issued: 2,
    returned: 0,
    pending: false,
    remainingPaise: 30000,
  };
  p.flow.eligibility = { items: [row, row] };
  await lookupPhone(p);
  assert.throws(() => p.find(/PRIMER ·/));
  p.flow.eligibility = { items: [{ ...row, returned: -1 }] };
  await lookupPhone(p);
  assert.throws(() => p.find(/PRIMER ·/));
  assert.equal(p.posts().length, 0);
});
test("Mobile intake refuses a blocked return, holds pending books and retains the independent waiver path", async () => {
  const p = await servicePhone({
    eligibility: {
      window: {
        policy: "Books",
        late: true,
        mode: "BLOCK",
        deadline: "2026-01-01",
      },
    },
  });
  await lookupPhone(p);
  assert.equal(p.find(/PRIMER ·/).disabled, true);
  assert.match(p.screen(), /Window closed/);
  p.flow.eligibility.window.mode = "REVIEW";
  await lookupPhone(p);
  assert.equal(p.find(/PRIMER ·/).disabled, false);
  assert.match(p.screen(), /Waiver required/);
  p.flow.eligibility = {
    items: [
      {
        skuId: "PRIMER",
        issued: 2,
        returned: 0,
        pending: true,
        remainingPaise: 60000,
      },
    ],
  };
  await lookupPhone(p);
  assert.equal(p.find(/PRIMER ·/).disabled, true);
  assert.equal(p.posts().length, 0);
});
test("Mobile intake keeps the quantity within the issued balance and clears earlier replacement evidence", async () => {
  const p = await servicePhone({
    eligibility: {
      items: ["PRIMER", "MATH"].map((skuId) => ({
        skuId,
        issued: 4,
        returned: 2,
        pending: false,
        remainingPaise: 20000,
      })),
    },
  });
  await lookupPhone(p);
  await p.taps(/PRIMER ·/);
  p.fill("Reason", "Wrong edition");
  p.fill("Replacement SKU (optional)", "HINDI");
  const submit = () => p.find("Request independent approval");
  for (const invalid of ["", "0", "1.0", "+1", "1e0", "-2", "3", "200000"]) {
    p.fill("Quantity", invalid);
    assert.equal(submit().disabled, true, invalid);
  }
  p.fill("Quantity", "2");
  assert.equal(submit().disabled, false);
  await p.taps(/MATH ·/);
  assert.equal(p.find("Quantity").value, "1");
  assert.equal(p.find("Reason").value, "");
  assert.equal(p.find("Replacement SKU (optional)").value, "");
  assert.equal(submit().disabled, true);
  p.fill("Reason", "Damaged spine");
  p.fill("Replacement SKU (optional)", "bad/sku");
  assert.equal(submit().disabled, true);
  p.fill("Replacement SKU (optional)", "");
  p.fill("Quantity", "2");
  await submit().onPress();
  assert.equal(p.posts().length, 1);
  const input = p.posts()[0].options.body;
  assert.equal(input.skuId, "MATH");
  assert.equal(input.quantity, 2);
  assert.equal(input.replacementSkuId, undefined);
});
test("Mobile intake ignores a delayed response after the invoice or receipt changes", async () => {
  let release;
  const p = await servicePhone({
    delayedEligibility: new Promise((resolve) => (release = resolve)),
  });
  assert.equal(p.find("Look up issued titles").disabled, true);
  p.fill("Invoice ID", p.invoice.toUpperCase());
  p.fill("Receipt ID", p.receipt.toUpperCase());
  const reading = p.taps("Look up issued titles");
  await render();
  p.fill("Receipt ID", randomUUID());
  release();
  await reading;
  assert.throws(() => p.find(/PRIMER ·/));
  const submitted = p.requests.find((r) => r.op === "returnEligibility").options
    .body;
  assert.equal(submitted.receiptId, p.receipt);
  assert.equal(submitted.invoiceId, p.invoice);
  assert.equal(p.posts().length, 0);
});
