import { requireExplicitAction } from "./explicitAction";
import React, { useEffect, useState } from "react";
import { call } from "../../packages/api-client";
import type {
  ShopSchool,
  BookshopResults,
} from "../../packages/contracts/bookshop";
import { money, stamp, useTask } from "../../packages/ui/shared";
import { BagQR } from "./SchoolRecords";
import { CheckoutRehearsal } from "./CheckoutRehearsal";
import { FamilyOrders } from "./FamilyJourney";

function guestOrigin() {
  switch (window.location.hostname) {
    case "staff.nbbh.shop":
      return "https://nbbh.shop";
    case "staff.staging.nbbh.shop":
      return "https://staging.nbbh.shop";
    case "127.0.0.1":
    case "localhost":
      return "http://" + window.location.hostname + ":4102";
    default:
      return "";
  }
}
function Notice({
  school,
  refresh,
}: {
  school: ShopSchool;
  refresh: () => Promise<void>;
}) {
  const { run, busy, alert } = useTask();
  const current = school.collection;
  function save(collection: ShopSchool["collection"]) {
    run(async () => {
      await call("publishNotice", {
        id: school.id,
        version: school.version,
        body: { collection },
      });
      await refresh();
    });
  }
  return (
    <details className="box stack">
      <summary>
        {current ? "Edit pickup instructions" : "Add pickup instructions"}
      </summary>
      <p>
        Only publish the school’s designated public desk and contact number.
        These details are visible to families while intake is open.
      </p>
      <form
        onKeyDown={requireExplicitAction}
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          save({
            desk: String(data.get("desk")),
            hours: String(data.get("hours")),
            phone: String(data.get("phone")),
          });
        }}
      >
        <fieldset className="stack" disabled={busy}>
          <label>
            Collection point
            <input
              name="desk"
              required
              minLength={2}
              maxLength={140}
              defaultValue={current?.desk}
              placeholder="Building and counter"
            />
          </label>
          <label>
            Collection dates and hours (IST)
            <input
              name="hours"
              required
              minLength={2}
              maxLength={100}
              defaultValue={current?.hours}
            />
          </label>
          <label>
            Public help number
            <input
              name="phone"
              type="tel"
              required
              pattern="(?:[+]91[ ]?)?[0-9]{10}"
              defaultValue={current?.phone}
              placeholder="10 digits"
            />
          </label>
          {alert}
          <div className="actions">
            <button>Publish pickup instructions</button>
            {current && (
              <button
                className="light"
                type="button"
                onClick={() => {
                  if (
                    confirm(
                      "Remove the public pickup instructions for " +
                        school.name +
                        "?",
                    )
                  )
                    save(null);
                }}
              >
                Unpublish
              </button>
            )}
          </div>
        </fieldset>
      </form>
    </details>
  );
}
function Listings({ school }: { school: ShopSchool }) {
  const [page, setPage] = useState(1),
    [data, setData] = useState<BookshopResults>(),
    [failed, fail] = useState(false),
    [retry, reload] = useState(0),
    [chosen, choose] = useState(""),
    [copied, copy] = useState("");
  const origin = guestOrigin();
  useEffect(() => {
    const controller = new AbortController();
    setData(undefined);
    fail(false);
    choose("");
    copy("");
    call("shopLists", {
      query: { school: school.id, page: String(page) },
      signal: controller.signal,
    })
      .then((result) => {
        if (!controller.signal.aborted) setData(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, [school.id, page, retry]);
  if (failed)
    return (
      <p role="alert">
        Could not load lists.{" "}
        <button onClick={() => reload(retry + 1)}>Retry lists</button>
      </p>
    );
  if (!data || data.page !== page)
    return <p role="status">Checking published lists…</p>;
  const selected =
    data.items.find((x) => x.recipeId === chosen) ?? data.items[0];
  if (!selected)
    return <p>No available sets. Refresh the desk to check intake.</p>;
  const url =
    origin +
    "/?" +
    new URLSearchParams({ event: school.id, list: selected.recipeId });
  const amount = selected.requiredPaise || selected.optionalPaise;
  return (
    <>
      <section className="box stack">
        <div className="row">
          <h3>Published booklists</h3>
          <b>{data.total} lists</b>
        </div>
        <label>
          Set for families
          <select
            value={selected.recipeId}
            onChange={(e) => {
              choose(e.target.value);
              copy("");
            }}
          >
            {data.items.map((row) => (
              <option value={row.recipeId} key={row.recipeId}>
                {[
                  "Class " + row.classLabel,
                  row.section,
                  row.language2,
                  row.language3,
                  row.academicYear,
                  row.kind,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </option>
            ))}
          </select>
        </label>
        {(data.hasMore || page > 1) && (
          <div className="actions">
            <button
              className="light"
              disabled={page === 1}
              onClick={() => setPage(page - 1)}
            >
              Previous lists
            </button>
            Page {page}
            <button
              className="light"
              disabled={!data.hasMore}
              onClick={() => setPage(page + 1)}
            >
              Next lists
            </button>
          </div>
        )}
        <div className="shopShare">
          {origin && <BagQR id={url} label="Open this school booklist" />}
          <div className="stack">
            <strong>
              {money(selected.requiredPaise)} for{" "}
              {selected.copies - selected.optionalCopies} required copies
            </strong>
            <span>
              {selected.optionalCopies} optional ·{" "}
              {money(selected.optionalPaise)} extra for all
            </span>
            <small>{selected.titles.join(" · ")}</small>
            {origin ? (
              <>
                <div className="actions">
                  <a href={url} target="_blank" rel="noopener noreferrer">
                    Open family view ↗
                  </a>
                  <button
                    className="light"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(url);
                        copy("Link copied");
                      } catch {
                        copy(url);
                      }
                    }}
                  >
                    Copy set link
                  </button>
                </div>
                {copied && <small role="status">{copied}</small>}
                {origin.startsWith("http:") && (
                  <small>
                    Local preview only. This link opens on this computer.
                  </small>
                )}
              </>
            ) : (
              <small>Public links are disabled on this host.</small>
            )}
          </div>
        </div>
      </section>
      {amount > 0 && (
        <CheckoutRehearsal key={selected.recipeId} amount={amount} />
      )}
    </>
  );
}
export function FamilyShop({ navigate }: { navigate: (tab: string) => void }) {
  const [schools, setSchools] = useState<ShopSchool[]>(),
    [id, select] = useState(""),
    [orders, showOrders] = useState(false),
    [revision, bump] = useState(0);
  const { busy, alert, run } = useTask();
  async function refresh() {
    const data = await call("shopDesk");
    setSchools(data.schools);
    bump((n) => n + 1);
  }
  useEffect(() => {
    run(refresh);
  }, []);
  const school = schools?.find((s) => s.id === id) ?? schools?.[0];
  return (
    <section className="stack shopDesk">
      <div className="row">
        <h2>Family bookshop</h2>
        <button disabled={busy} className="light" onClick={() => run(refresh)}>
          Refresh shop
        </button>
      </div>
      <p>
        Check pickup demand and share a school’s published set. Families pay the
        cashier at school after approval.
      </p>
      {alert}
      {school ? (
        <>
          <div className="box stack">
            <label>
              School for bookshop
              <select
                value={school.id}
                onChange={(e) => select(e.target.value)}
              >
                {schools!.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.id} · {s.active ? "Open" : "Closed"}
                  </option>
                ))}
              </select>
            </label>
            <div className="shopNumbers">
              {[
                ["In review or revision", school.review],
                ["Awaiting cash", school.awaitingPayment],
                ["To pack", school.packing],
                ["Ready to collect", school.collectionReady],
              ].map(([label, count]) => (
                <div key={label}>
                  <small>{label}</small>
                  <b>{count}</b>
                </div>
              ))}
            </div>
            {school.collection && (
              <p role="status">
                {school.collection.desk} · {school.collection.hours} IST ·{" "}
                {school.collection.phone}
              </p>
            )}
            {school.changed && (
              <small>Pickup notice updated {stamp(school.changed)}</small>
            )}
            <div className="actions">
              <button
                className="light"
                onClick={() => navigate("School setup")}
              >
                Manage intake
              </button>
              <button className="light" onClick={() => navigate("Booklists")}>
                Manage booklists
              </button>
            </div>
          </div>
          <div
            className="actions familyTools"
            role="group"
            aria-label="Bookshop tools"
          >
            <button
              aria-pressed={!orders}
              className={orders ? "light" : ""}
              onClick={() => showOrders(false)}
            >
              Published sets
            </button>
            <button
              aria-pressed={orders}
              className={orders ? "" : "light"}
              onClick={() => showOrders(true)}
            >
              Orders &amp; reconciliation
            </button>
            <button
              className="light"
              onClick={() => navigate("Family pickup replay")}
            >
              Training replay
            </button>
          </div>
          {orders ? (
            <FamilyOrders
              key={school.id + "-" + revision}
              school={school.id}
              navigate={navigate}
            />
          ) : (
            <>
              <Notice
                key={school.id + "-" + school.version}
                school={school}
                refresh={refresh}
              />
              {school.active ? (
                <Listings key={school.id + "-" + revision} school={school} />
              ) : (
                <p className="note">
                  Intake is closed. Check staffing and booklists in School setup
                  before sharing links.
                </p>
              )}
            </>
          )}
        </>
      ) : (
        schools && <p>No schools have been configured.</p>
      )}
    </section>
  );
}
