import React, { useEffect, useState } from "react";
import { money, stamp } from "../../packages/ui/shared";
import { selectionTotals, type Booklist } from "./selection";
import { Icon, Jacket } from "./Bookshop";

const count = (n: number) => n + (n === 1 ? " copy" : " copies");
export function Basket({
  list,
  exclude,
  omit,
  review,
  school,
}: {
  list: Booklist;
  exclude: string[];
  omit: (ids: string[]) => void;
  review: () => void;
  school: string;
}) {
  const [query, search] = useState("");
  const [filter, show] = useState("All");
  const words = query.toLocaleLowerCase().trim().split(/\s+/);
  const { items } = list;
  const totals = selectionTotals(items, exclude);
  const removed = items.filter((i) => exclude.includes(i.skuId));
  const matching = items.filter(
    (i) =>
      (filter === "All" ||
        (filter === "Optional" && i.optional) ||
        (filter === "Included" && !exclude.includes(i.skuId)) ||
        (filter === "Excluded" && exclude.includes(i.skuId))) &&
      words.every((w) =>
        [i.title, i.category, i.edition, i.skuId]
          .join(" ")
          .toLocaleLowerCase()
          .includes(w),
      ),
  );
  return (
    <section className="basket" id="school-set">
      <div className="items">
        <div className="row">
          <h2>School set</h2>
          <small>
            {items.length} {items.length === 1 ? "title" : "titles"} ·{" "}
            {list.academicYear || "Current list"}
            {list.recipeVersion ? " · v" + list.recipeVersion : ""}
          </small>
        </div>
        <a href="#basket-summary" className="mobile-estimate">
          <span>{count(totals.copies)} · {money(totals.total)}</span>
          <span>View estimate ↓</span>
        </a>
        <p>
          Already have a book? Check the edition before removing it. Optional
          items are yours to add.
        </p>
        {(items.length > 5 || items.some((i) => i.optional)) && (
          <div className="item-filter">
            <input
              aria-label="Search this set"
              type="search"
              value={query}
              placeholder="Find a book or edition"
              onChange={(e) => search(e.target.value)}
            />
            <select
              aria-label="Show titles"
              value={filter}
              onChange={(e) => show(e.target.value)}
            >
              {["All", "Included", "Optional", "Excluded"].map((x) => (
                <option key={x} value={x}>
                  {x} titles
                </option>
              ))}
            </select>
          </div>
        )}
        {!matching.length && (
          <p className="line">
            No matching titles.{" "}
            <button
              className="text-button"
              onClick={() => {
                show("All");
                search("");
              }}
            >
              Reset filters
            </button>
          </p>
        )}
        {matching.map((i) => {
          const included = !exclude.includes(i.skuId);
          return (
            <article
              key={i.skuId}
              className={"book-row" + (included ? "" : " off")}
            >
              <div className="thumb">
                <Jacket grade={list.classLabel} theme={items.indexOf(i) % 4} />
              </div>
              <div>
                <small>
                  {i.category || "Book"}
                  {i.optional ? " · Optional" : ""}
                </small>
                <h3>
                  {i.quantity} × {i.title}
                  {i.edition && " · " + i.edition}
                </h3>
                <b>{money(i.pricePaise * i.quantity)}</b>
                {i.quantity > 1 && <small> · {money(i.pricePaise)} each</small>}
              </div>
              <button
                className={included ? "light" : "soft"}
                aria-label={
                  (included
                    ? "Remove "
                    : i.optional
                      ? "Add "
                      : "Undo removal of ") + i.title
                }
                onClick={() =>
                  omit(
                    included
                      ? [...exclude, i.skuId]
                      : exclude.filter((id) => id !== i.skuId),
                  )
                }
              >
                {included ? "Remove" : i.optional ? "Add" : "Undo"}
              </button>
            </article>
          );
        })}
      </div>
      <aside className="summary box stack" id="basket-summary" tabIndex={-1}>
        <span className="tag">Your selection</span>
        <h2>{school}</h2>
        <p>
          {[
            "Class " + list.classLabel,
            list.section && "Section " + list.section,
            list.language2,
            list.language3,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <div className="summary-lines" aria-live="polite">
          <div className="row">
            <span>{count(totals.copies)} selected</span>
            <b>{money(totals.total)}</b>
          </div>
          {totals.optionalCopies > 0 && (
            <small>
              Includes {count(totals.optionalCopies)} of optional items
            </small>
          )}
          {removed.length > 0 && (
            <details>
              <summary>
                {count(totals.skipped)} left out · {money(totals.skippedPaise)}{" "}
                less
              </summary>
              {removed.map((i) => (
                <p key={i.skuId}>
                  {i.quantity} × {i.title}
                </p>
              ))}
            </details>
          )}
          <div className="row">
            <span>Due online</span>
            <b>₹0</b>
          </div>
          <div className="row estimate">
            Estimate <b>{money(totals.total)}</b>
          </div>
          {!totals.copies && <p>Include at least one item to continue.</p>}
        </div>
        <button disabled={!totals.copies} onClick={review}>
          Review quote <Icon name="arrow" />
        </button>
        <small>
          Check the final amount before submitting. Your school reviews the
          order before reserving copies. Pay cash at school.
        </small>
      </aside>
    </section>
  );
}

export function CopyValue({ value, label }: { value: string; label: string }) {
  const [message, set] = useState("");
  useEffect(() => {
    set("");
  }, [value]);
  return (
    <button
      type="button"
      className="text-button no-print"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          set("Copied");
        } catch {
          set("Select the text to copy it");
        }
      }}
    >
      <Icon name="copy" />
      {message || label}
    </button>
  );
}

export function Deadline({
  expires,
  serverTime,
}: {
  expires: string;
  serverTime: string;
}) {
  const [left, tick] = useState<number>();
  useEffect(() => {
    const start = Date.now();
    const remaining = Date.parse(expires) - Date.parse(serverTime);
    const sync = () =>
      tick(Math.max(0, Math.ceil((remaining - (Date.now() - start)) / 1000)));
    sync();
    const id = setInterval(sync, 1000);
    return () => clearInterval(id);
  }, [expires, serverTime]);
  return (
    <aside className="deadline">
      <b>
        {left === undefined
          ? "Reservation"
          : left
            ? Math.floor(left / 60) +
              "m " +
              String(left % 60).padStart(2, "0") +
              "s left to pay"
            : "Deadline reached. Check with the school desk."}
      </b>
      <small>Cash payment deadline · {stamp(expires)}</small>
    </aside>
  );
}
