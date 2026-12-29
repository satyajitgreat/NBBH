import { z } from "zod";
import { request } from "node:http";
// Only the private guide socket can be mounted in a hosted API container.
// No URL, proxy, headers or socket name can be supplied by an ERP client.
export function privateGuideTransport(
  socketPath = "/run/nbbh-guide/ollama.sock",
): typeof fetch {
  return async (_url, init) => {
    if (typeof init?.body !== "string" || !init.signal)
      throw Error("Invalid guide request");
    const body = init.body,
      signal = init.signal;
    return new Promise<Response>((resolve, reject) => {
      const req = request(
        {
          socketPath,
          path: "/api/chat",
          method: "POST",
          agent: false,
          signal,
          headers: {
            "content-type": "application/json",
            "content-length": Buffer.byteLength(body),
          },
        },
        (res) => {
          if (res.statusCode !== 200) {
            res.destroy();
            reject(Error("Guide unavailable"));
            return;
          }
          const chunks: Buffer[] = [];
          let size = 0;
          res.on("error", reject);
          res.on("data", (chunk: Buffer) => {
            size += chunk.length;
            if (size > 8192) {
              reject(Error("Response too large"));
              res.destroy();
              return;
            }
            chunks.push(chunk);
          });
          res.on("end", () =>
            resolve(new Response(new Uint8Array(Buffer.concat(chunks)))),
          );
        },
      );
      req.on("error", reject);
      req.end(body);
    });
  };
}
function check(ok: unknown, code: string, status: number) {
  if (!ok) throw Object.assign(new Error(code), { code, status });
}
type Entry = [string, string, string];
// Only reviewed, full-phrase navigation requests. No generated identifiers.
export const staffTasks: Entry[] = [
  ["checkout", "Checkout", "make a sale|new bill|बिल बनाएं|বিল তৈরি করুন"],
  [
    "myPickups",
    "Paid pickups",
    "paid collections|paid pickup|পরিশোধ করা অর্ডার",
  ],
  [
    "refund",
    "Return",
    "return a book|exchange|return or exchange|refund|किताब वापस करें|বই ফেরত|বই বদল",
  ],
  [
    "closeShift",
    "Close shift",
    "close till|blind count|पाली बंद करें|শিফট বন্ধ করুন",
  ],
  [
    "queue",
    "Orders",
    "order queue|packing orders|review orders|ऑर्डर|অর্ডারের তালিকা",
  ],
  ["inspectPickup", "Hand over", "pick list|check pickup|issue books|বই দিন"],
  ["receive", "Receive", "goods receipt|receive stock"],
  ["seal", "Seal", "seal bag|seal a set"],
  ["packingDesk", "Packing bench", "pack sets|packing"],
  [
    "stockDesk",
    "Stock control",
    "stock|stock count|transfer|inventory|स्टॉक|মজুত গণনা",
  ],
  ["schoolWorkflow", "Live workflow", "workflow"],
  ["schoolFulfilment", "Carton sorting", "sort cartons"],
  ["schoolFulfilment", "Packing & dispatch", "dispatch"],
  ["schoolFulfilment", "School receiving", "receive cartons"],
  ["schoolFulfilment", "Mobile handover", "handover"],
  ["deliveryDesk", "Delivery exceptions", "delivery problems"],
  ["returnInventory", "Return inspection", "inspect returns"],
  ["restock", "Restock", "shortage|reorder|shortages"],
  ["importHistory", "Import old records", "import review|legacy records"],
  ["cashDesk", "Cash custody", "cash transfers|cash drops|cash payout"],
  [
    "financialBooks",
    "Finance",
    "financial books|sales|sales report|reports|बिक्री रिपोर्ट|বিক্রির রিপোর্ট",
  ],
  [
    "schoolProfit",
    "Finance",
    "school profit|school profitability|margin|profit|school commission",
  ],
  ["staffAccess", "Staff access", "staff invitations|employees"],
  [
    "controlDesk",
    "Administration",
    "directory|customer directory|supplier directory",
  ],
  [
    "proposeBatch",
    "Administration",
    "opening balances|opening advances|old balances|customer deposits",
  ],
  [
    "serviceBacklog",
    "Administration",
    "open cases|service backlog|payment holds",
  ],
  [
    "gateStatus",
    "Administration",
    "incident status|service pause|পরিষেবার অবস্থা|सेवा की स्थिति",
  ],
  ["reviewAlert", "Administration", "access alerts|security review"],
  ["requestSweep", "Administration", "replenishment worker|planning jobs"],
  [
    "claimDesk",
    "Administration",
    "upi reports|offline payment reports|unverified payments",
  ],
  [
    "bankDesk",
    "Trade",
    "bank reconciliation|upi reconciliation|bank statements|bank fees",
  ],
  [
    "settlementDesk",
    "Trade",
    "customer receipts|credit notes|customer payments",
  ],
  [
    "customerActions",
    "Trade",
    "customer returns|trade refunds|settlement reversals",
  ],
  ["returnPolicies", "Trade", "return agreements|return policy"],
  [
    "accountingDesk",
    "Trade",
    "school commissions|period close|commission payout",
  ],
  ["routeAgreements", "Trade", "route agreements|direct payables"],
  ["costDesk", "Trade", "publisher terms|historical cost"],
  ["lookupReturn", "Approvals", "return vouchers|payout proof|refund evidence"],
  [
    "paymentDesk",
    "Administration",
    "payment exceptions|bank evidence|payment management|পেমেন্ট সমস্যা|भुगतान समस्या",
  ],
  ["payeeDesk", "Administration", "upi signs|merchant address"],
  ["guestAccessDesk", "Administration", "lost guest access|হারানো অর্ডার কোড"],
  ["seasonalReport", "Administration", "seasonal demand|forecast"],
  ["pickupWatch", "Pickup review", "pickup refunds"],
  ["tradeList", "Trade", "credit sales|trade returns"],
  ["supplierDesk", "Supplier ledger", "supplier payments|purchase economics"],
  ["curriculum", "Booklists", "curriculum|school booklists"],
  ["economics", "Economics", "event costs"],
  ["simulateQuotation", "Quotation simulator", "school quotation|commission simulator|simulate school profit"],
  ["requests", "Approvals", "approve returns|review refunds|approval preview"],
  ["audit", "Audit", "audit log"],
  ["importHistory", "Imports", "catalogue import"],
  ["aliases", "Search names", "catalogue aliases"],
];
export const guestTasks: Entry[] = [
  [
    "SELECT_SET",
    "Select your school, class and languages on this page.",
    "select set|school set|book list|किताबों का सेट|বইয়ের সেট|বইয়ের তালিকা",
  ],
  [
    "SET_LANGUAGE",
    "Choose the second or third language in the set form.",
    "set language|choose language|भाषा चुनें|ভাষা বাছুন",
  ],
  [
    "ADD_ITEM",
    "Review the class list and include the required title before requesting a quote.",
    "add item|add book|किताब जोड़ें|বই যোগ করুন",
  ],
  [
    "REMOVE_ITEM",
    "Use the class list or the change option on the current order. Review the revised total before accepting.",
    "remove item|remove book|किताब हटाएं|বই বাদ দিন",
  ],
  [
    "SHOW_QUOTE",
    "Use Review quote to see the calculated total before submitting.",
    "show quote|preview bill|quotation|कुल राशि|মোট দাম",
  ],
  [
    "REQUEST_APPROVAL",
    "Check your quote and use Accept this quote and submit for staff review.",
    "request approval|submit order|send order|ऑर्डर भेजें|অর্ডার পাঠান",
  ],
  [
    "TRACK_OWN_ORDER",
    "Select your order on this device or use Recover an existing order.",
    "track order|track my order|order status|मेरा ऑर्डर|আমার অর্ডার|অর্ডারের অবস্থা",
  ],
  [
    "GET_OWN_BILL",
    "Choose an issued order to print its bill. For a new order, review the quote first.",
    "my bill|generate bill|get my bill|बिल दिखाएं|আমার বিল",
  ],
  [
    "HELP",
    "Choose a school set, review a quote or recover your order. Ask the service counter for help with a missing code.",
    "help|lost code|मदद|সাহায্য|কোড হারিয়েছি",
  ],
];
const guestHelp: Record<string, [string, string]> = {
  SELECT_SET: ["अपना स्कूल, कक्षा और भाषाएँ चुनें।", "আপনার স্কুল, শ্রেণি ও ভাষা বাছুন।"],
  SET_LANGUAGE: [
    "सेट में दूसरी या तीसरी भाषा चुनें।",
    "সেটের দ্বিতীয় বা তৃতীয় ভাষা বাছুন।",
  ],
  ADD_ITEM: [
    "कक्षा की सूची से किताब चुनकर नया कुल देखें।",
    "শ্রেণির তালিকা থেকে বই যোগ করে নতুন মোট দাম দেখুন।",
  ],
  REMOVE_ITEM: [
    "किताब हटाकर नई राशि जाँचें। फिर बदलाव स्वीकार करें।",
    "বই বাদ দিয়ে নতুন দাম দেখুন। তারপর পরিবর্তনটি নিশ্চিত করুন।",
  ],
  SHOW_QUOTE: [
    "भेजने से पहले कुल राशि देखने के लिए “राशि जाँचें” चुनें।",
    "পাঠানোর আগে মোট দাম দেখতে “দাম যাচাই করুন” বাছুন।",
  ],
  REQUEST_APPROVAL: [
    "राशि जाँचें और मंज़ूरी के लिए ऑर्डर भेजें।",
    "দাম যাচাই করে অনুমোদনের জন্য অর্ডার পাঠান।",
  ],
  TRACK_OWN_ORDER: [
    "अपना ऑर्डर चुनें या “पुराना ऑर्डर खोलें” दबाएँ।",
    "নিজের অর্ডার বাছুন অথবা “আগের অর্ডার খুলুন” চাপুন।",
  ],
  GET_OWN_BILL: ["बिल देखने के लिए अपना ऑर्डर खोलें।", "বিল দেখতে আপনার অর্ডার খুলুন।"],
  HELP: [
    "गुप्त कोड खो गया हो तो सेवा काउंटर पर जाएँ।",
    "গোপন কোড হারিয়ে গেলে পরিষেবা কাউন্টারে যান।",
  ],
};
const normalize = (s: string) =>
  s.normalize("NFC").trim().toLowerCase().replace(/ +/g, " ");
export function guideMatch(
  phrase: string,
  guest: boolean,
  allowed: string[],
  location?: string,
) {
  const words = normalize(phrase).replace(
    /^(?:please )?(?:show |open |find )?/,
    "",
  );
  const entry = (guest ? guestTasks : staffTasks).find(
    ([, view, aliases]) =>
      (!guest && normalize(view) === words) ||
      aliases
        .split("|")
        .some((s) => [words, normalize(phrase)].includes(normalize(s))),
  );
  check(entry, "OUT_OF_SCOPE", 422);
  const [intent, target] = entry!;
  if (guest && guestHelp[intent]) {
    if (/\p{Script=Bengali}/u.test(phrase))
      return { intent, target: guestHelp[intent][1] };
    if (/\p{Script=Devanagari}/u.test(phrase))
      return { intent, target: guestHelp[intent][0] };
  }
  if (intent === "lookupReturn" && !allowed.includes("controlDesk")) {
    check(
      allowed.includes("refund") && allowed.includes(intent),
      "FORBIDDEN",
      403,
    );
    return { intent, target: "Return" };
  }
  if (!guest)
    check(
      allowed.includes(intent) &&
        !(target === "Imports" && !allowed.includes("controlDesk")) &&
        !(
          intent === "queue" &&
          location === "shop" &&
          allowed.includes("checkout")
        ),
      "FORBIDDEN",
      403,
    );
  return { intent, target };
}
// The optional private classifier receives only the vetted alias. The model can
// confirm the deterministic choice or defer. It cannot change the destination.
export function classifier(
  model?: string,
  send: typeof fetch = fetch,
  now = Date.now,
) {
  let busy = false,
    failures = 0,
    retry = 0;
  let attempted: number | null = null,
    success: number | null = null,
    attempts = 0,
    accepted = 0;
  const valid = !!model && /^[a-z0-9_.:-]{1,64}$/i.test(model);
  const classify = async (
    phrase: string,
    intent: string,
    choices: string[],
  ) => {
    if (!valid || busy || now() < retry || !choices.includes(intent))
      return false;
    busy = true;
    attempted = now();
    attempts++;
    try {
      const format = z.strictObject({
        intent: z.enum([...choices, "REJECT"]),
        classLabel: z.null(),
        schoolLabel: z.null(),
        language2: z.null(),
        language3: z.null(),
        itemLabel: z.null(),
        quantity: z.null(),
      });
      const response = await send("http://127.0.0.1:11434/api/chat", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(1500),
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model,
          stream: false,
          format: z.toJSONSchema(format),
          options: { temperature: 0, num_predict: 120, num_ctx: 1024 },
          messages: [
            {
              role: "system",
              content:
                "Choose a permitted navigation intent or REJECT. All other fields must be null.",
            },
            { role: "user", content: phrase },
          ],
        }),
      });
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw Error();
      }
      const reader = response.body.getReader(),
        decoder = new TextDecoder("utf-8", { fatal: true });
      let raw = "", bytes = 0;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          bytes += value.byteLength;
          if (bytes > 8192) throw Error();
          raw += decoder.decode(value, { stream: true });
        }
        raw += decoder.decode();
      } finally {
        await reader.cancel().catch(() => {});
      }
      const parsed = format.parse(JSON.parse(JSON.parse(raw).message.content));
      success = now();
      if (parsed.intent === intent) accepted++;
      failures = retry = 0;
      return parsed.intent === intent;
    } catch {
      if (++failures >= 3) retry = now() + 60000;
      return false;
    } finally {
      busy = false;
    }
  };
  const iso = (value: number | null) =>
    value === null ? null : new Date(value).toISOString();
  return Object.assign(classify, {
    health: () => ({
      state: !model
        ? "DISABLED"
        : !valid
          ? "CONFIGURATION_ERROR"
          : retry > now()
            ? "PAUSED"
            : busy
              ? "BUSY"
              : failures
                ? "DEGRADED"
                : success === null
                  ? "UNTESTED"
                  : "AVAILABLE",
      attempts,
      accepted,
      failures,
      attempted: iso(attempted),
      success: iso(success),
      retry: retry > now() ? iso(retry) : null,
    }),
  });
}
const socketMode =
  ["production", "staging"].includes(process.env.APP_ENV ?? "") ||
  process.env.NBBH_GUIDE_SOCKET === "1";
const suggest = classifier(
  process.env.NBBH_LOCAL_GUIDE_MODEL,
  socketMode ? privateGuideTransport() : fetch,
);
export function guideHealth() {
  return {
    ...suggest.health(),
    transport: socketMode ? "PRIVATE_SOCKET" : "LOOPBACK",
  };
}

export async function taskGuide(
  phrase: string,
  guest: boolean,
  allowed: string[],
  location?: string,
) {
  const result = guideMatch(phrase, guest, allowed, location);
  const choices = [
    ...new Set(
      (guest ? guestTasks : staffTasks)
        .map((x) => x[0])
        .filter((op) => guest || allowed.includes(op)),
    ),
  ];
  const confirmed = await suggest(normalize(phrase), result.intent, choices);
  return { ...result, confirmed };
}
