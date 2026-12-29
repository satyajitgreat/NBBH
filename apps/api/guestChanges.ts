import { check, total, type DB } from "./core.js";
import { familyQuote } from "./guestService.js";
import { orders } from "./orders.js";

const label = (s: string) =>
  s.normalize("NFC").toLowerCase().trim().replace(/ +/g, " ");
const itemsKey = (groups: any[]) =>
  JSON.stringify(
    groups.map((g) => [
      g.recipeId,
      g.recipeVersion ?? null,
      g.items.map((x: any) => [
        x.skuId,
        x.title,
        x.edition ?? null,
        x.quantity,
        x.pricePaise,
      ]),
    ]),
  );
// Customer-entered text never enters the model, an order record or a generated route.
// Resolve against this customer's quote and one explicitly chosen child.
export async function guestChanges(
  db: DB,
  op: string,
  a: any,
  b: any,
  id: string,
  v: number,
  key: string,
) {
  const o = await db.one(
    "select * from orders where id=$1 and owner=$2 for update",
    id,
    a.uid,
  );
  check(o, "FORBIDDEN", 403);
  id = o.id;
  check(o.version === v, "STALE_VERSION", 412);
  const d = o.detail;
  check(["DRAFT", "APPROVED"].includes(o.state) && d.quoteId, "INVALID_STATE");
  if (o.state === "APPROVED")
    check(
      !(await db.one("select outstanding_payment($1) paused", id)).paused,
      "DIGITAL_PAYMENT_REVIEW",
    );
  const groups = d.childGroups ?? [d];
  if (op === "confirmGuestChange") {
    const prior = await db.one(
      "select result from commands where key=$1 and uid=$2 and role='GUEST'",
      b.proposalId,
      a.uid,
    );
    const p = prior?.result;
    check(
      p?.purpose === "SET_CHANGE" &&
        p.proposalId === b.proposalId &&
        p.id === id &&
        p.version === v &&
        p.quoteId === d.quoteId &&
        p.state === o.state &&
        p.preview,
      "PROPOSAL_INVALID",
      412,
    );
    check(Date.parse(p.expiresAt) > Date.now(), "PROPOSAL_EXPIRED", 412);
    let result;
    if (o.state === "APPROVED") {
      check(p.intent === "REMOVE_ITEM", "INVALID_STATE");
      result = await orders(
        db,
        "amend",
        a,
        {
          remove: [p.item.skuId],
          ...(d.childGroups ? { childNumber: p.childNumber } : {}),
        },
        id,
        v,
      );
    } else {
      const [first, ...siblings] = p.preview.groups.map((g: any) => ({
        recipeId: g.recipeId,
        exclude: g.exclude,
      }));
      result = await orders(db, "estimate", a, { ...first, siblings }, id, v);
    }
    // Any repricing or change of edition rolls back the same transaction, including released holds.
    check(
      itemsKey(result.childGroups ?? [result]) === itemsKey(p.preview.groups) &&
        result.totalPaise === p.preview.totalPaise,
      "REPRICE_REQUIRED",
      412,
    );
    return result;
  }
  check(
    op === "previewGuestChange" && groups[b.childNumber - 1],
    "INVALID_SELECTION",
    422,
  );
  const text = label(b.phrase);
  const suffix =
    /^([\p{L}\p{N}\p{M} ._()-]{1,90}) (বাদ দিন|যোগ করুন|हटाएं|हटाएँ|जोड़ें)$/u.exec(
      text,
    );
  const match = suffix
    ? [text, suffix[2], suffix[1]]
    : /^(?:please )?(remove|add|restore|हटाएं|हटाएँ|जोड़ें) ([\p{L}\p{N}\p{M} ._()-]{1,90})$/u.exec(
        text,
      );
  check(match, "OUT_OF_SCOPE", 422);
  const removing = ["remove", "हटाएं", "हटाएँ", "বাদ দিন"].includes(match![1]);
  check(removing || o.state === "DRAFT", "REQUOTE_REQUIRED", 422);
  const child = groups[b.childNumber - 1];
  const recipe = removing
    ? child
    : (
        await db.one(
          "select detail from published_recipes where event=$1 and id=$2 for share",
          o.event,
          child.recipeId,
        )
      )?.detail;
  check(recipe, "RECIPE_REPLACED", 412);
  const name = match![2];
  const matches = recipe.items.filter(
    (x: any) =>
      (removing || child.exclude.includes(x.skuId)) &&
      [label(x.title), label(x.skuId)].includes(name),
  );
  check(matches.length, "OUT_OF_SCOPE", 422);
  const expiresAt = new Date(
    Math.min(
      Date.now() + 120000,
      o.deadline ? new Date(o.deadline).getTime() : Infinity,
    ),
  );
  check(expiresAt.getTime() > Date.now(), "HOLD_EXPIRED");
  const base = {
    id,
    version: v,
    quoteId: d.quoteId,
    state: o.state,
    proposalId: key,
    purpose: "SET_CHANGE",
    intent: removing ? "REMOVE_ITEM" : "ADD_ITEM",
    expiresAt,
    childNumber: b.childNumber,
    originalPaise: d.totalPaise,
  };
  if (matches.length > 1 && !b.skuId) return { ...base, choices: matches };
  const item = b.skuId
    ? matches.find((x: any) => x.skuId === b.skuId)
    : matches[0];
  check(item, "INVALID_SELECTION", 422);
  check(!removing || child.items.length > 1, "NO_ITEMS", 422);
  const updated = structuredClone(groups);
  const target = updated[b.childNumber - 1];
  target.exclude = removing
    ? [...target.exclude, item.skuId]
    : target.exclude.filter((sku: string) => sku !== item.skuId);
  let preview;
  if (o.state === "DRAFT") {
    const [first, ...siblings] = updated.map((x: any) => ({
      recipeId: x.recipeId,
      exclude: x.exclude,
    }));
    const q = await familyQuote(db, o.event, { ...first, siblings });
    preview = { groups: q.childGroups ?? [q], totalPaise: q.totalPaise };
  } else {
    target.items = target.items.filter((x: any) => x.skuId !== item.skuId);
    const products = await db.all(
      "select sku,price from products where sku=any($1) order by sku for share",
      d.items.map((x: any) => x.skuId),
    );
    const prices = new Map(products.map((r: any) => [r.sku, Number(r.price)]));
    for (const group of updated) {
      for (const x of group.items) {
        check(prices.has(x.skuId), "REPRICE_REQUIRED", 412);
        x.pricePaise = prices.get(x.skuId);
      }
    }
    preview = {
      groups: updated,
      totalPaise: total(updated.flatMap((g: any) => g.items)),
    };
  }
  preview.groups = preview.groups.map((g: any) => ({
    recipeId: g.recipeId,
    recipeVersion: g.recipeVersion,
    items: g.items,
    exclude: g.exclude,
  }));
  check(
    preview.totalPaise > 0 && preview.totalPaise <= 1e12,
    "ORDER_SIZE",
    422,
  );
  return { ...base, choices: [], item, preview };
}
