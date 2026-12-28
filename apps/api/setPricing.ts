import { priceSet } from "../../packages/discount.js";
import { check, type DB } from "./core.js";

type Line = {
  quantity: number;
  disposition: string;
  netPaise?: number;
};

// A single-copy return uses the floor of line net / quantity first. A
// positive total alone still allows a zero-value copy on another line.
export function checkReturnableSet(items: Line[]) {
  check(
    items.every((i) => i.disposition === "EXCLUDE" ||
      (Number.isSafeInteger(i.netPaise) && i.netPaise! >= i.quantity)),
    "SET_DISCOUNT_TOO_HIGH",
    422,
  );
}

export function priceSaleSet(items: Line[], rateBps: number) {
  const price = priceSet(items, rateBps);
  checkReturnableSet(items);
  return price;
}

// Recheck the current counter prices even if the recipe snapshot predates
// a catalogue update. An administrator can always switch off an old rule.
export async function checkRecipeDiscount(db: DB, recipe: string, rateBps: number) {
  if (!rateBps) return;
  const items = await db.all(
    `select p.sku "skuId", p.price::float8 "pricePaise",
            (item->>'quantity')::int quantity, 'HAND_OVER' disposition
       from recipes r
       cross join lateral jsonb_array_elements(r.detail->'items') item
       left join products p on p.sku = item->>'skuId'
      where r.id=$1`,
    recipe,
  );
  check(items.length && items.every((i) => i.pricePaise > 0 && i.quantity > 0),
    "INVALID_ITEM", 422);
  priceSaleSet(items, rateBps);
}
