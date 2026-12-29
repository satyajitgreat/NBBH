import React, { useEffect, useState } from "react";
import type { SavedOffer } from "../../packages/contracts/schoolCopy";
import { SaveOffer, SavedOffers, useQuotationSave } from "./SchoolOffer";
import { call } from "../../packages/api-client/browser";
import type {
  BookshopResults,
  ShopSchool,
} from "../../packages/contracts/bookshop";
import type {
  QuotationInput,
  QuotationPreview,
} from "../../packages/contracts/quotation";
import { money, paise } from "../../packages/ui/shared";

type List = BookshopResults["items"][number];
type Selection = { list: List; sets: string; includeOptional: boolean };
const pct = (bps: number | null) =>
  bps === null ? "—" : (bps / 100).toFixed(2) + "%";
const listName = (l: List) =>
  [
    "Class " + l.classLabel,
    l.section,
    l.language2,
    l.language3,
    l.academicYear,
    l.kind,
  ]
    .filter(Boolean)
    .join(" · ");
const defaults = {
  commission: "10",
  compare: "15",
  target: "10",
  discount: "0",
  fixed: "0",
  perSet: "0",
  cap: "",
  sets: "100",
  price: "",
  cost: "",
  books: "",
};
type Fields = typeof defaults;
function quantity(s: string) {
  if (!/^[1-9]\d{0,5}$/.test(s) || Number(s) > 100000)
    throw Error("Enter 1 to 1,00,000 whole sets per class.");
  return Number(s);
}
function rate(s: string, discount = false) {
  const n = paise(s);
  if (n > (discount ? 9999 : 10000))
    throw Error(
      discount ? "Discount must be below 100%." : "Rates cannot exceed 100%.",
    );
  return n;
}
function prepare(
  school: string,
  rows: Selection[],
  f: Fields,
  basis: QuotationInput["basis"],
): QuotationInput {
  for (const value of [
    f.perSet,
    f.fixed,
    ...(f.cap ? [f.cap] : []),
    ...(!school
      ? [f.cost, f.price, ...(basis === "books" ? [f.books] : [])]
      : []),
  ]) {
    if (paise(value) > 1e12)
      throw Error("Each amount must be at most ₹10,00,00,00,000.");
  }
  if (!school && paise(f.price) === 0)
    throw Error("Enter a positive selling price.");
  if (school && !rows.length)
    throw Error("Choose at least one published booklist.");
  if (!school && (!f.price || !f.cost))
    throw Error("Enter the sale price and cost per set to start.");
  if (!school && basis === "books" && !f.books)
    throw Error("Enter the book portion of the selling price.");
  const source: QuotationInput["source"] = school
    ? {
        kind: "lists",
        school,
        lines: rows.map(({ list, sets, includeOptional }) => ({
          recipeId: list.recipeId,
          sets: quantity(sets),
          includeOptional,
        })),
      }
    : {
        kind: "manual",
        sets: quantity(f.sets),
        pricePaise: paise(f.price),
        costPaise: paise(f.cost),
        booksPaise: basis === "books" ? paise(f.books) : 0,
      };
  return {
    source,
    basis,
    commissionBps: rate(f.commission),
    compareBps: rate(f.compare),
    targetBps: rate(f.target),
    discountBps: rate(f.discount, true),
    capPaise: f.cap === "" ? null : paise(f.cap),
    fixedPaise: paise(f.fixed),
    perSetPaise: paise(f.perSet),
  };
}
const failures: Record<string, string> = {
  QUOTE_COST_MISSING:
    "A selected item has no product cost. Correct it before quoting.",
  QUOTE_MIXED_YEARS: "Use booklists from the same academic year.",
  QUOTE_LIST_UNAVAILABLE:
    "A list is unavailable or empty. Refresh the lists and check the selection.",
  QUOTE_TOO_LARGE:
    "This projection exceeds the supported amount. Reduce the quantities or prices.",
  QUOTE_NO_SALES: "The projected selling price must be positive.",
  QUOTE_BOOKS_EXCEED_PRICE:
    "The book portion cannot exceed the full set price.",
  FRESH_MFA_REQUIRED: "Refresh your administrator verification, then retry.",
  UNAUTHENTICATED: "Your session expired. Sign in as an administrator.",
  FORBIDDEN: "Only administrators may run this simulation.",
};
function Forecast({
  q,
  rows,
  choose,
  command,
  manualName,
}: {
  manualName: string;
  command: ReturnType<typeof useQuotationSave>;
  q: QuotationInput;
  rows: Selection[];
  choose: (bps: number) => void;
}) {
  const [result, set] = useState<QuotationPreview>();
  const [error, fail] = useState("");
  const [attempt, retry] = useState(0);
  const payload = JSON.stringify(q);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      call("simulateQuotation", {
        body: JSON.parse(payload),
        signal: controller.signal,
      })
        .then((value) => {
          if (!controller.signal.aborted) set(value);
        })
        .catch((e) => {
          if (!controller.signal.aborted)
            fail(
              failures[e.code] ??
                "Unable to calculate. Check the inputs and your connection.",
            );
        });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [payload, attempt]);
  if (error)
    return (
      <div className="qsEmpty" role="alert">
        {error}
        <button
          type="button"
          onClick={() => {
            fail("");
            retry(attempt + 1);
          }}
        >
          Retry
        </button>
      </div>
    );
  if (!result)
    return (
      <div className="qsEmpty" role="status">
        Calculating the quotation…
      </div>
    );
  const r = result,
    a = r.proposed,
    b = r.comparison,
    delta = a.netPaise - b.netPaise;
  const loss = a.netPaise < 0;
  return (
    <div className="qsStack">
      {(r.schoolName || manualName.trim()) && (
        <h3 className="qsSchool">{r.schoolName ?? manualName.trim()}</h3>
      )}
      <div className={"qsProfit" + (loss ? " isLoss" : "")} aria-live="polite">
        <div className="qsLine">
          <span>Projected net profit</span>
          <span className="qsTag">
            {loss ? "Loss" : a.meetsTarget ? "Target met" : "Below target"}
          </span>
        </div>
        <strong>{money(a.netPaise)}</strong>
        <div>
          {pct(a.marginBps)} net margin ·{" "}
          {money(
            Math.sign(a.netPaise) * Math.round(Math.abs(a.netPaise) / r.sets) ||
              0,
          )}{" "}
          per set
        </div>
        <div className="qsPair">
          <span>
            Gross profit<b>{money(r.grossPaise)}</b>
            {pct(r.grossMarginBps)} of sales
          </span>
          <span>
            School commission<b>{money(a.commissionPaise)}</b>
            {pct(a.rateBps)} proposed
          </span>
        </div>
      </div>
      <SaveOffer q={q} result={r} command={command} />
      <div className="qsCard">
        <h3>How much can we offer?</h3>
        {r.eligiblePaise === 0 ? (
          <p role="status">
            There are no eligible sales. The commission rate has no effect.
          </p>
        ) : (
          <>
            <div className="qsLine">
              <span>Maximum for a {pct(q.targetBps)} net margin</span>
              <b>
                {r.targetLimitBps === null
                  ? "Unreachable"
                  : pct(r.targetLimitBps)}
              </b>
            </div>
            <div className="qsLine">
              <span>Maximum without a loss</span>
              <b>{r.breakEvenBps === null ? "None" : pct(r.breakEvenBps)}</b>
            </div>
            {r.breakEvenBps === null ? (
              <p className="qsWarning">
                This quote loses money even at 0% commission. Review the selling
                price and costs.
              </p>
            ) : r.targetLimitBps === null ? (
              <p className="qsWarning">
                Even a zero commission falls short of your target.
              </p>
            ) : (
              q.commissionBps !== r.targetLimitBps && (
                <button
                  type="button"
                  className="light"
                  onClick={() => choose(r.targetLimitBps!)}
                >
                  Try the target limit · {pct(r.targetLimitBps)}
                </button>
              )
            )}
          </>
        )}
        {q.capPaise !== null && (
          <small>
            Commission is capped at {money(q.capPaise)} for this quotation. All
            limits include this cap.
          </small>
        )}
        <p className="qsDelta">
          {pct(a.rateBps)} vs {pct(b.rateBps)} ·{" "}
          {delta === 0
            ? "Same net profit"
            : money(Math.abs(delta)) +
              (delta > 0 ? " more" : " less") +
              " net profit at " +
              pct(a.rateBps)}
        </p>
      </div>
      <div className="qsCard">
        <h3>Compare offers</h3>
        <small>Select a rate to try it. Gross profit stays constant.</small>
        <div className="qsTable">
          <table aria-label="Commission scenarios">
            <thead>
              <tr>
                <th>Rate</th>
                <th>School</th>
                <th>Net profit</th>
                <th>Margin</th>
              </tr>
            </thead>
            <tbody>
              {r.scenarios.map((s) => (
                <tr
                  key={s.rateBps}
                  className={s.rateBps === a.rateBps ? "qsChosen" : ""}
                >
                  <td>
                    <button
                      type="button"
                      aria-pressed={s.rateBps === a.rateBps}
                      onClick={() => choose(s.rateBps)}
                    >
                      {pct(s.rateBps)}
                    </button>
                  </td>
                  <td>{money(s.commissionPaise)}</td>
                  <td className={s.netPaise < 0 ? "qsNegative" : ""}>
                    {money(s.netPaise)}
                  </td>
                  <td>{pct(s.marginBps)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="qsCard">
        <h3>Profit calculation · {r.sets.toLocaleString("en-IN")} sets</h3>
        {(
          [
            ["List value", r.listPaise],
            ["Discount", -r.discountPaise],
            ["Net sales", r.salesPaise],
            ["Cost of goods", -r.costPaise],
            ["Gross profit", r.grossPaise],
            ["School commission", -a.commissionPaise],
            ["Expenses per set × sets", -r.variablePaise],
            ["Fixed expenses", -r.fixedPaise],
            ["Net profit", a.netPaise],
          ] as const
        ).map(([label, value]) => (
          <div
            key={label}
            className={
              "qsLine" +
              (["Gross profit", "Net profit", "Net sales"].includes(label)
                ? " qsTotal"
                : "")
            }
          >
            <span>{label}</span>
            <b>{money(value || 0)}</b>
          </div>
        ))}
        <small>
          Commission applies to {money(r.eligiblePaise)} in{" "}
          {q.basis === "books" ? "book" : "total"} sales after discount. The fee
          is rounded to the nearest paisa on the combined amount.
        </small>
        {r.lines.length > 0 && (
          <details>
            <summary>Booklist costs per set</summary>
            {r.lines.map((line, i) => (
              <div key={line.recipeId}>
                <b>{listName(rows[i].list)}</b>
                <p>
                  {line.sets} sets · List {money(line.pricePaise)} · Books{" "}
                  {money(line.booksPaise)} · Cost {money(line.costPaise)}
                </p>
              </div>
            ))}
          </details>
        )}
      </div>
      <small>
        Net profit is a pre-tax operating estimate after the costs entered.
        Limits use exact amounts before rounding the displayed percentages.
      </small>
    </div>
  );
}

export function QuotationSimulator({ userId }: { userId: string }) {
  const [latest, remember] = useState<SavedOffer>();
  const command = useQuotationSave(userId, remember);
  const [reviewing, review] = useState(false);
  const [schools, setSchools] = useState<ShopSchool[]>([]);
  const [school, schoolId] = useState("");
  const [manualName, nameManual] = useState("");
  const [lists, setLists] = useState<List[]>([]);
  const [page, turn] = useState(1);
  const [more, hasMore] = useState(false);
  const [rows, select] = useState<Selection[]>([]);
  const [f, set] = useState(defaults);
  const [basis, base] = useState<QuotationInput["basis"]>("books");
  const [problem, notice] = useState("");
  const [pending, loading] = useState(true);
  const [refresh, again] = useState(0);
  const [listRetry, retryList] = useState(0);
  useEffect(() => {
    const ac = new AbortController();
    call("shopDesk", { signal: ac.signal })
      .then(({ schools }: { schools: ShopSchool[] }) => {
        if (ac.signal.aborted) return;
        const eligible = schools.filter((s) => s.active && s.lists > 0);
        setSchools(eligible);
        schoolId(eligible[0]?.id ?? "");
        loading(eligible.length > 0);
      })
      .catch(() => {
        if (!ac.signal.aborted) {
          notice(
            "School lists could not be loaded. You can still use a manual quotation.",
          );
          loading(false);
        }
      });
    return () => ac.abort();
  }, [refresh]);
  useEffect(() => {
    if (!school) return;
    const ac = new AbortController();
    notice("");
    loading(true);
    call("shopLists", {
      query: { school, page: String(page) },
      signal: ac.signal,
    })
      .then((data: BookshopResults) => {
        if (ac.signal.aborted) return;
        setLists((old) => {
          const seen = new Set(old.map((l) => l.recipeId));
          return page === 1
            ? data.items
            : [...old, ...data.items.filter((l) => !seen.has(l.recipeId))];
        });
        hasMore(data.hasMore);
        if (page === 1 && data.items.length)
          select([{ list: data.items[0], sets: "100", includeOptional: true }]);
        loading(false);
      })
      .catch(() => {
        if (!ac.signal.aborted) {
          notice("Cannot load this school's lists. Refresh and try again.");
          loading(false);
        }
      });
    return () => ac.abort();
  }, [school, page, listRetry]);
  function switchSchool(id: string) {
    select([]);
    nameManual("");
    setLists([]);
    hasMore(false);
    turn(1);
    schoolId(id);
    notice("");
    loading(!!id);
    base(id ? "books" : "all");
  }
  const update = (key: keyof Fields, v: string) =>
    set((old) => ({ ...old, [key]: v }));
  const field = (key: keyof Fields, label: string, placeholder = "") => (
    <label>
      {label}
      <input
        inputMode={key === "sets" ? "numeric" : "decimal"}
        value={f[key]}
        placeholder={placeholder}
        maxLength={14}
        onChange={(e) => update(key, e.target.value)}
      />
    </label>
  );
  const names = new Map<string, number>();
  for (const l of lists) {
    const name = listName(l);
    names.set(name, (names.get(name) ?? 0) + 1);
  }
  const isAmbiguous = (l: List) => (names.get(listName(l)) ?? 0) > 1;
  const choose = (bps: number) => update("commission", String(bps / 100));
  let request: QuotationInput | undefined,
    message = "";
  try {
    request = prepare(school, rows, f, basis);
  } catch (e) {
    message = (e as Error).message;
  }
  return (
    <section className="qs">
      <div className="qsLine">
        <h2>Quotation simulator</h2>
        <span className="qsTag">Admin only</span>
      </div>
      <p>
        {reviewing
          ? "Review the saved terms and download the school copy. Your current calculation is hidden."
          : "Estimate NBBH’s profit before offering a school commission. These scenarios do not change agreements, stock or accounts."}
      </p>
      <SavedOffers latest={latest} open={reviewing} setOpen={review} />
      <nav
        className="qsJump"
        aria-label="Quotation sections"
        hidden={reviewing}
      >
        <a href="#quote-input">Edit offer</a>
        <a href="#quote-profit">View profit ↓</a>
      </nav>
      <div className="qsGrid" hidden={reviewing}>
        <div className="qsStack" id="quote-input">
          <div className="qsCard">
            <div className="qsLine">
              <h3>School & volume</h3>
              <button
                type="button"
                className="light"
                onClick={() => {
                  switchSchool("");
                  base("books");
                  set(defaults);
                  setSchools([]);
                  loading(true);
                  again(refresh + 1);
                }}
              >
                Reset
              </button>
            </div>
            <label>
              Quotation source
              <select
                value={school}
                disabled={pending}
                onChange={(e) => switchSchool(e.target.value)}
              >
                <option value="">Manual quotation</option>
                {schools.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.id}
                  </option>
                ))}
              </select>
            </label>
            {problem && (
              <p role="alert">
                {problem}
                {school && (
                  <button type="button" onClick={() => retryList((n) => n + 1)}>
                    Retry lists
                  </button>
                )}
              </p>
            )}
            {pending && <small>Reading published lists…</small>}
            {!pending && !school && (
              <>
                <label>
                  School name (optional)
                  <input
                    placeholder="New school"
                    maxLength={120}
                    value={manualName}
                    onChange={(e) => nameManual(e.target.value)}
                  />
                </label>
                <div className="qsPair">
                  {field("sets", "Expected sets")}
                  {field("price", "Price per set (₹)")}
                  {field("cost", "Cost per set (₹)")}
                  {basis === "books" && field("books", "Books in price (₹)")}
                </div>
                <small>
                  Enter the full price before discount and the landed cost per
                  set.
                </small>
              </>
            )}
            {school && (
              <>
                {rows.map((row, i) => {
                  const change = (part: Partial<Selection>) =>
                    select(
                      rows.map((r) => (r === row ? { ...row, ...part } : r)),
                    );
                  return (
                    <div className="qsList" key={row.list.recipeId}>
                      <label>
                        Booklist {i + 1}
                        <select
                          value={row.list.recipeId}
                          onChange={(e) =>
                            change({
                              list: lists.find(
                                (l) => l.recipeId === e.target.value,
                              )!,
                            })
                          }
                        >
                          {lists.map((l) => (
                            <option
                              key={l.recipeId}
                              value={l.recipeId}
                              disabled={rows.some(
                                (r) =>
                                  r !== row && r.list.recipeId === l.recipeId,
                              )}
                            >
                              {listName(l)}{isAmbiguous(l) ? " · " + l.recipeId : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                      {isAmbiguous(row.list) && (
                        <small className="qsListId">Booklist ID · {row.list.recipeId}</small>
                      )}
                      <div className="qsPair">
                        <label>
                          Expected sets
                          <input
                            inputMode="numeric"
                            value={row.sets}
                            maxLength={6}
                            onChange={(e) => change({ sets: e.target.value })}
                          />
                        </label>
                        <span>
                          Price per set
                          <b>
                            {money(
                              row.list.requiredPaise +
                                (row.includeOptional
                                  ? row.list.optionalPaise
                                  : 0),
                            )}
                          </b>
                        </span>
                      </div>
                      {row.list.optionalCopies > 0 && (
                        <label className="qsCheck">
                          <input
                            type="checkbox"
                            checked={row.includeOptional}
                            onChange={(e) =>
                              change({ includeOptional: e.target.checked })
                            }
                          />
                          Include optional items ·{" "}
                          {money(row.list.optionalPaise)}
                        </label>
                      )}
                      {rows.length > 1 && (
                        <button
                          type="button"
                          className="light"
                          onClick={() => select(rows.filter((r) => r !== row))}
                        >
                          Remove list {i + 1}
                        </button>
                      )}
                    </div>
                  );
                })}
                {more && !problem && (
                  <button
                    type="button"
                    className="light"
                    disabled={pending}
                    onClick={() => turn(page + 1)}
                  >
                    Load more lists
                  </button>
                )}
                {rows.length < Math.min(100, lists.length) && (
                  <button
                    type="button"
                    className="light"
                    onClick={() =>
                      select([
                        ...rows,
                        {
                          list: lists.find(
                            (l) =>
                              !rows.some((r) => r.list.recipeId === l.recipeId),
                          )!,
                          sets: "100",
                          includeOptional: true,
                        },
                      ])
                    }
                  >
                    + Add another class
                  </button>
                )}
                <small>
                  Published prices and current product costs. Set the expected
                  volume for each class, counting each family once.
                </small>
              </>
            )}
          </div>
          <div className="qsCard">
            <h3>Commission offer</h3>
            <label>
              Commission applies to
              <select
                value={basis}
                onChange={(e) =>
                  base(e.target.value as QuotationInput["basis"])
                }
              >
                <option value="books">Books only</option>
                <option value="all">All items</option>
              </select>
            </label>
            <div className="qsPair">
              {field("commission", "Proposed rate (%)")}
              {field("compare", "Compare with (%)")}
            </div>
            <input
              type="range"
              aria-label="Adjust commission"
              min="0"
              max="100"
              step="0.25"
              value={Math.min(100, Number(f.commission) || 0)}
              onChange={(e) => update("commission", e.target.value)}
            />
            <div className="qsPair">
              {field("target", "Target net margin (%)")}
              {field("cap", "Cap in ₹ (optional)", "No cap")}
            </div>
            <small>
              Starting values are illustrative. This models a new agreement on
              the projected sales only.
            </small>
          </div>
          <div className="qsCard">
            <h3>Discount & expenses</h3>
            {field("discount", "Selling discount (%)")}
            {field("perSet", "Packing, transport & other costs per set (₹)")}
            {field("fixed", "Total fixed costs & overhead (₹)")}
            <small>
              Assume all projected sets are collected. Include expected costs
              only once. Unentered costs are excluded.
            </small>
          </div>
        </div>
        <div className="qsOutput" id="quote-profit">
          {request ? (
            <Forecast
              key={JSON.stringify(request)}
              q={request}
              rows={rows}
              choose={choose}
              manualName={manualName}
              command={command}
            />
          ) : (
            <div role="status" className="qsEmpty">
              {pending ? "Loading booklists…" : message}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
