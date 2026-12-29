import { requireExplicitAction } from "./explicitAction";
import React, { useEffect, useState } from "react";
import { call } from "../../packages/api-client";
import { useTask } from "../../packages/ui/shared";
import { TradeSchools } from "./TradeSchools";
import { SaleCosts } from "./SaleCosts";
import { Profit } from "./Profit";
const yearLabel = (n: number) => n + "–" + (n + 1);
export function SchoolLinks({
  user,
  refresh,
}: {
  user: string;
  refresh: () => Promise<void>;
}) {
  const { busy, run, alert } = useTask();
  const [data, set] = useState<any>(),
    [event, pick] = useState(""),
    [unlink, remove] = useState(false),
    [revision, next] = useState(0);
  async function load() {
    set(await call("schoolDirectory"));
    next((n) => n + 1);
    pick("");
    remove(false);
  }
  useEffect(() => {
    void run(load);
  }, []);
  const selected = data?.events.find((x: any) => x.id === event);
  return (
    <>
      <SaleCosts
        user={user}
        refresh={async () => {
          next((n) => n + 1);
          await refresh();
        }}
      />
      {data && <Profit key={revision} directory={data.events} />}
      {data && (
        <TradeSchools
          events={data.events}
          user={user}
          refresh={async () => {
            next((n) => n + 1);
            await refresh();
          }}
        />
      )}
      <details className="box">
        <summary>School and academic year links</summary>
        <fieldset className="stack" disabled={busy}>
          {alert}
          <p>
            Use the same permanent code for the same school across events.
            Confirm each event’s academic year from the school records. A link
            changes reporting only.
          </p>
          <button className="soft" onClick={() => run(load)}>
            Refresh links
          </button>
          <label>
            School event to link
            <select
              value={event}
              onChange={(e) => {
                pick(e.target.value);
                remove(false);
              }}
            >
              <option value="">Select event</option>
              {data?.events.map((x: any) => (
                <option value={x.id} key={x.id}>
                  {x.id} · {x.label} ·{" "}
                  {x.code ? x.code + " " + yearLabel(x.year) : "Unlinked"}
                </option>
              ))}
            </select>
          </label>
          {selected && (
            <form
              className="stack"
              key={event}
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                run(async () => {
                  await call("linkSchool", {
                    id: event,
                    version: selected.version,
                    body: {
                      reference: f.get("reference"),
                      reason: f.get("reason"),
                      ...(unlink
                        ? { unlink: true }
                        : {
                            schoolCode: f.get("code"),
                            name: f.get("name"),
                            year: Number(f.get("year")),
                          }),
                    },
                  });
                  await load();
                });
              }}
            >
              {selected.code && (
                <label>
                  <input
                    type="checkbox"
                    checked={unlink}
                    onChange={(e) => remove(e.target.checked)}
                  />
                  Remove current link
                </label>
              )}
              <div className="row">
                {!unlink && (
                  <>
                    <label>
                      Permanent school code
                      <input
                        name="code"
                        required
                        defaultValue={selected.code ?? ""}
                        list="schoolCodes"
                      />
                    </label>
                    <datalist id="schoolCodes">
                      {data.events
                        .filter((s: any) => s.code)
                        .map((s: any) => (
                          <option value={s.code} key={s.id}>
                            {s.name}
                          </option>
                        ))}
                    </datalist>
                    <label>
                      Registered school name
                      <input
                        name="name"
                        minLength={2}
                        maxLength={150}
                        required
                        defaultValue={selected.name ?? ""}
                      />
                    </label>
                    <label>
                      Academic start year
                      <input
                        type="number"
                        min={1900}
                        max={2199}
                        name="year"
                        required
                        defaultValue={selected.year ?? ""}
                      />
                    </label>
                  </>
                )}
                <label>
                  Link reference
                  <input required name="reference" />
                </label>
                <label>
                  Link evidence
                  <input required minLength={3} name="reason" />
                </label>
                <button>Submit school link</button>
              </div>
            </form>
          )}
          {data?.links.map((s: any) => {
            const current = data.events.find((x: any) => x.id === s.event);
            return (
              <article className="box" key={s.id}>
                <strong>
                  {s.reference} · {s.state}
                </strong>
                <p>
                  Event {s.event} · Revision {s.revision} ·{" "}
                  {s.code
                    ? s.code + " · " + s.name + " · " + yearLabel(s.year)
                    : "Remove link"}
                </p>
                <p>
                  {s.maker} · {s.reason}
                </p>
                {s.reviewer ? (
                  <small>
                    {s.reviewer} · {s.decision}
                  </small>
                ) : (
                  <>
                    <p>
                      Currently{" "}
                      {current.code
                        ? current.code +
                          " · " +
                          current.name +
                          " · " +
                          yearLabel(current.year)
                        : "unlinked"}
                    </p>
                    {s.maker !== user && (
                      <form
                        onKeyDown={requireExplicitAction}
                        className="row"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const action = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
                          if (action !== "yes" && action !== "no") return;
                          const approve = action === "yes";
                          const reason = new FormData(e.currentTarget).get("reason");
                          run(async () => {
                            await call("decideSchoolLink", {
                              id: s.id,
                              version: s.version,
                              body: { approve, reason },
                            });
                            await load();
                          });
                        }}
                      >
                        <label>
                          Review link {s.reference}
                          <input name="reason" required minLength={3} />
                        </label>
                        <button
                          value="yes"
                          disabled={current.version !== s.revision}
                        >
                          Approve link {s.reference}
                        </button>
                        <button className="soft" value="no">
                          Decline link {s.reference}
                        </button>
                      </form>
                    )}
                  </>
                )}
              </article>
            );
          })}
        </fieldset>
      </details>
    </>
  );
}
