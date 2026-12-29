import React from "react";
import { Lines, money } from "../../packages/ui/shared";
import { useText } from "./Language";
import {
  listLabel,
  removedTitles,
  type Booklist,
  type Item,
} from "./selection";

type Selection = Booklist & {
  exclude: string[];
  omittedItems?: Item[];
};

export function RemovedBooks({
  selection,
  recipes,
}: {
  selection: Selection;
  recipes: Booklist[];
}) {
  const t = useText();
  if (!selection.exclude?.length) return null;
  // Historical selections can outlive a published list. Prefer the original
  // titles, and only use the exact recipe to fill gaps in older snapshots.
  const list = recipes.find((r) => r.recipeId === selection.recipeId);
  return (
    <p className="note">
      {t("Removed ·")}{" "}
      {removedTitles(selection.exclude, {
        ...selection,
        items: [...(selection.omittedItems ?? []), ...(list?.items ?? [])],
      })}
    </p>
  );
}

type Child = Selection & { totalPaise: number };
type Family = {
  childGroups: Child[];
  collectedChildren?: number[];
  refundedChildren?: number[];
};

export function ChildSets({
  order,
  recipes,
  controls,
}: {
  order: Family;
  recipes: Booklist[];
  controls?: (child: Child, number: number) => React.ReactNode;
}) {
  const t = useText();
  return (
    <>
      {order.childGroups.map((child, index) => {
        // The order's child number also identifies its handover and refund.
        const number = index + 1;
        return (
          <section className="box stack" key={number}>
            <h3>
              {t("Child")} {number} ·{" "}
              {[child.classLabel, child.language2, child.language3]
                .filter(Boolean)
                .join(" · ")}
            </h3>
            {child.recipeVersion && (
              <small>
                {listLabel(child)} · v{child.recipeVersion}
              </small>
            )}
            {order.collectedChildren?.includes(number) && (
              <p>{t("Collected")}</p>
            )}
            {order.refundedChildren?.includes(number) && <p>{t("Refunded")}</p>}
            <Lines items={child.items} />
            <RemovedBooks selection={child} recipes={recipes} />
            <strong>
              {t("Subtotal")} {money(child.totalPaise)}
            </strong>
            {controls?.(child, number)}
          </section>
        );
      })}
    </>
  );
}
