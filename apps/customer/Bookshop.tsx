import { useText, LanguageSelect } from "./Language";
import React, { useEffect, useRef, useState } from "react";
import { call } from "./requests";
import type { BookshopResults } from "../../packages/contracts/bookshop";
import { money } from "../../packages/ui/shared";

export type { PublicSchool as School } from "../../packages/contracts/bookshop";
import type { PublicSchool as School } from "../../packages/contracts/bookshop";
const paths = {
  arrow: "M4 12h16m-7-7 7 7-7 7",
  search: "M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5",
  bag: "M4 8h16l1 13H3L4 8Zm4 1V6a4 4 0 0 1 8 0v3",
  check: "m4 12 5 5L20 6",
  pin: "M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1 1 14 0Zm-4 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  school: "M3 21h18M5 21V10h14v11M2 10l10-7 10 7M10 21v-7h4v7",
  plus: "M5 12h14M12 5v14",
  copy: "M8 8h12v13H8zM4 16V3h12",
};
export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      height="20"
      width="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

export function BookshopMark({ active = false }: { active?: boolean }) {
  const t = useText();
  return (
        <a
          className="wordmark"
          href={active ? "#order-detail" : "/"}
          aria-label={
            active
              ? t("Navin Bharati Book House · My order")
              : t("Navin Bharati Book House home")
          }
        >
          <svg viewBox="0 0 54 51" width="54" height="51" aria-hidden="true">
            <circle cx="27" cy="16" r="10" fill="#ffa833" />
            <path
              d="M27 1v2m-15 3 3 3m24 0 3-3"
              stroke="#d1562a"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <path
              fill="#146055"
              stroke="#fffdf7"
              strokeWidth="2"
              d="M2 17Q16 17 27 28Q38 17 52 17V43Q37 41 27 49Q16 41 2 43Z"
            />
            <path
              fill="#fffdf7"
              stroke="#146055"
              strokeWidth="2.6"
              strokeLinejoin="round"
              d="M7 13Q19 14 27 24Q35 14 47 13V36Q37 36 27 44Q17 36 7 36Z"
            />
            <path
              d="M27 24v19M13 21l8 4m-8 3 8 4m12-7 8-4m-8 11 8-4"
              stroke="#146055"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </svg>
          <span>
            Navin Bharati<small>Book House</small>
          </span>
        </a>
  );
}

export function ShopHeader({
  find,
  active,
}: {
  find?: () => void;
  active: boolean;
}) {
  const t = useText();
  return (
    <header className="mast">
      <div className="wrap">
        <BookshopMark active={active} />
        <nav aria-label="Bookshop">
          <LanguageSelect />
          {!active && <a href="/teacher" className="studyLink">{t("Study room")}</a>}
          {!active && <a href="/#booklists">{t("Booklists")}</a>}
          <a href="#collection-guide">{t("How it works")}</a>
          {find && (
            <button className="recoverLink" onClick={find}>
              <Icon name="bag" />
              {t("Find my order")}{" "}
            </button>
          )}
          {active && (
            <a href="#order-detail">
              <Icon name="bag" />
              {t("My order")}{" "}
            </a>
          )}
        </nav>
      </div>
    </header>
  );
}

// Decorative class jackets, distinct from the edition names on the school list.
export function Jacket({ grade, theme }: { grade: string; theme: number }) {
  return (
    <div aria-hidden="true" className={"jacket cover" + theme}>
      <div className="paper"></div>
      <div className="hardback">
        {grade.length <= 3 ? (
          <>
            <small>CLASS</small>
            <strong>{grade}</strong>
          </>
        ) : (
          <small>NBBH</small>
        )}
        <svg viewBox="0 0 120 80" fill="none">
          {theme === 0 ? (
            <>
              <circle cx="80" cy="24" r="18" fill="#ffd267" />
              <path d="M0 69L42 13l31 40 24-20 25 19v34H0Z" fill="#a4ded0" />
              <path d="M28 32l14-19 15 20-13-7-6 6-4-5Z" fill="#fff4d3" />
              <path d="M0 45q33 0 67 15t57-1v26H0Z" fill="#17665d" />
              <path d="M0 70q62-9 122-28v43H0Z" fill="#073f3a" />
            </>
          ) : theme === 1 ? (
            <>
              <circle cx="59" cy="45" r="31" fill="#ffd474" />
              <path
                d="M33 31q22 19 52-3M29 46q30 18 62-3M37 64q21 10 43-2"
                stroke="#ee8d52"
                strokeWidth="6"
              />
              <ellipse
                cx="60"
                cy="44"
                rx="55"
                ry="10"
                transform="rotate(-25 60 44)"
                stroke="#ffefc2"
                strokeWidth="4"
              />
              <path
                d="M22 5v14m-7-7h14m61 47v14m-7-7h14"
                stroke="#fff5d5"
                strokeWidth="3"
              />
            </>
          ) : theme === 2 ? (
            <>
              <path d="M66 3L98 28 76 65 40 37Z" fill="#ffe9a7" />
              <path d="M66 3l10 62 22-37-58 9Z" fill="#186257" />
              <path
                d="M76 65q8 14-16 13t-24 9"
                stroke="white"
                strokeWidth="2"
              />
              <path d="M-4 68Q4 54 19 58q4-13 17-7 8 2 12 17Z" fill="#ffdbbd" />
            </>
          ) : (
            <>
              <path d="M10 51l42-35v55zM76 73V28l41 45Z" fill="#f8b445" />
              <circle cx="81" cy="21" r="17" fill="#fa7652" />
              <path d="M12 75L51 40l40 35Z" fill="#ffd98f" />
              <path
                d="M12 18h16m-8-8v16m80 13h13m-13 7h13"
                stroke="#fff3d8"
                strokeWidth="3"
              />
            </>
          )}
        </svg>
      </div>
    </div>
  );
}

function Listing({ item: r }: { item: BookshopResults["items"][number] }) {
  const t = useText();
  const theme =
    Array.from(r.eventId + r.classLabel).reduce(
      (sum, c) => sum + c.codePointAt(0)!,
      0,
    ) % 4;
  const languages = [r.language2, r.language3].filter(Boolean).join(" + ");
  const title = [
    t("Class") + " " + r.classLabel,
    r.section && "Sec. " + r.section,
    languages,
  ]
    .filter(Boolean)
    .join(" · ");
  const price =
    r.copies === r.optionalCopies ? r.optionalPaise : r.requiredPaise;
  return (
    <a
      className="listing"
      href={"/?" + new URLSearchParams({ event: r.eventId, list: r.recipeId })}
    >
      <Jacket grade={r.classLabel} theme={theme} />
      <div className="listing-info">
        <span className="campus">{r.school}</span>
        <h3>{title}</h3>
        {(r.academicYear || r.kind) && (
          <small>
            {[
              r.academicYear,
              r.kind === "BOOKS"
                ? t("Books")
                : r.kind === "COMBINED"
                  ? t("Complete set")
                  : r.kind === "STATIONERY"
                    ? t("Stationery")
                    : r.kind,
            ]
              .filter(Boolean)
              .join(" · ")}
          </small>
        )}
        <p>{r.titles.join(", ")}</p>
        <div className="listing-bottom">
          <div>
            <b>{money(price)}</b>
            <small>
              {r.copies === r.optionalCopies
                ? t("All optional")
                : r.copies -
                  r.optionalCopies +
                  " " +
                  t("in set") +
                  (r.optionalCopies
                    ? " · " + r.optionalCopies + " " + t("optional")
                    : "")}
            </small>
          </div>
          <span className="view-list">
            {t("View set")} <Icon name="arrow" />
          </span>
        </div>
      </div>
    </a>
  );
}

const initial = { q: "", school: "", grade: "", page: 1 };
export function Bookshop({ schools }: { schools: School[] }) {
  const t = useText();
  const [query, setQuery] = useState(initial);
  const [results, setResults] = useState<BookshopResults>();
  const [state, setState] = useState<"loading" | "done" | "error">("loading");
  const [attempt, retry] = useState(0);
  const region = useRef<HTMLElement>(null);
  function change(partial: Partial<typeof initial>) {
    setState("loading");
    setQuery((old) => ({ ...old, page: 1, ...partial }));
  }
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(
      async () => {
        try {
          const data: BookshopResults = await call("findBooklists", {
            query: { ...query, q: query.q.trim(), page: String(query.page) },
            signal: controller.signal,
          });
          if (active) {
            setResults(data);
            setState("done");
          }
        } catch {
          if (active) setState("error");
        }
      },
      query.q ? 220 : 0,
    );
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, attempt]);
  const focus = () => {
    region.current?.focus({ preventScroll: true });
    region.current?.scrollIntoView({ block: "start" });
  };
  const grades = [...(results?.grades ?? [])].sort((a, b) =>
    a.localeCompare(b, "en-IN", { numeric: true }),
  );
  const filtered = !!(query.grade || query.school || query.q);
  return (
    <>
      <section className="welcome">
        <div className="hero-copy">
          <span className="kicker">{t("School bookshop")}</span>
          <h1>
            {t("School books,")} <br />
            <em>{t("sorted.")}</em>
          </h1>
          <p>
            {t(
              "Find your class booklist, keep the titles you need and collect your set at school.",
            )}{" "}
          </p>
          <form
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              focus();
            }}
          >
            <Icon name="search" />
            <input
              type="search"
              aria-label={t("Search school, title or language")}
              placeholder={t("School or title")}
              maxLength={80}
              value={query.q}
              onChange={(e) => change({ q: e.target.value })}
            />
            <button>{t("Search")}</button>
          </form>
        </div>
        <img
          className="book-art"
          src="/books.webp"
          alt=""
          width="1120"
          height="747"
          fetchPriority="high"
        />
      </section>
      <section
        id="booklists"
        tabIndex={-1}
        ref={region}
        className="browse"
        aria-labelledby="shelf-heading"
      >
        <div className="row filterline">
          <div>
            <h2 id="shelf-heading">{t("Find your booklist")}</h2>
            <p aria-live="polite">
              {state === "loading"
                ? t("Looking up school lists…")
                : state === "error"
                  ? t("Search unavailable")
                  : results?.total +
                    " " +
                    (results?.total === 1 &&
                    t("published booklists") === "published booklists"
                      ? "published booklist"
                      : t("published booklists")) +
                    " · " +
                    t("Pay cash at school")}
            </p>
          </div>
          <div className="filters">
            <select
              aria-label={t("School")}
              value={query.school}
              onChange={(e) => change({ school: e.target.value, grade: "" })}
            >
              <option value="">{t("All schools")}</option>
              {[...schools]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </select>
            <select
              aria-label={t("Class")}
              value={query.grade}
              onChange={(e) => change({ grade: e.target.value })}
            >
              <option value="">{t("All classes")}</option>
              {grades.map((s) => (
                <option value={s} key={s}>
                  {t("Class")} {s}
                </option>
              ))}
            </select>
          </div>
        </div>
        {filtered && (
          <div className="row active-search">
            <span>
              {[
                query.q.trim() && "“" + query.q.trim() + "”",
                schools.find((s) => s.id === query.school)?.name,
                query.grade && t("Class") + " " + query.grade,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
            <button className="text-button" onClick={() => change(initial)}>
              {t("Clear filters")}{" "}
            </button>
          </div>
        )}
        {state === "error" && (
          <div role="alert" className="box stack">
            <p>
              {t(
                "Booklists could not be loaded. Your orders are still available below.",
              )}{" "}
            </p>
            <button
              onClick={() => {
                setState("loading");
                retry(attempt + 1);
              }}
            >
              {t("Retry search")}{" "}
            </button>
          </div>
        )}
        {state === "loading" && (
          <div className="shelf-grid" aria-hidden="true">
            {[1, 2, 3, 4].map((k) => (
              <div key={k} className="placeholder" />
            ))}
          </div>
        )}
        {results && state === "done" && (
          <>
            {!results.items.length && (
              <div className="box stack">
                <h3>
                  {filtered
                    ? t("No matching booklists")
                    : t("No collections are open right now")}
                </h3>
                <p>
                  {filtered
                    ? t(
                        "Try a shorter title or clear the filters to see every school.",
                      )
                    : t(
                        "Check with the school desk for the next collection. Existing orders can still be recovered.",
                      )}
                </p>
              </div>
            )}
            <div className="shelf-grid">
              {results.items.map((item) => (
                <Listing item={item} key={item.recipeId} />
              ))}
            </div>
            {(results.hasMore || query.page > 1) && (
              <div className="pages">
                <button
                  className="light"
                  disabled={query.page === 1}
                  onClick={() => {
                    change({ page: query.page - 1 });
                    focus();
                  }}
                >
                  {t("Previous")}{" "}
                </button>
                <span>
                  {t("Page")} {results.page}
                </span>
                <button
                  className="light"
                  disabled={!results.hasMore}
                  onClick={() => {
                    change({ page: query.page + 1 });
                    focus();
                  }}
                >
                  {t("Next")}{" "}
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </>
  );
}
