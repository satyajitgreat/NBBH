import React, { useRef, useState } from "react";
import { call } from "../api-client";
// Only focus fixed, rendered controls. Never invoke an action or use model output as a selector.
const guestTargets: Record<string, string[]> = {
  SELECT_SET: ["class", "school"],
  SET_LANGUAGE: ["language", "class", "school"],
  REMOVE_ITEM: ["change", "items", "class"],
  ADD_ITEM: ["change", "items", "class"],
  SHOW_QUOTE: ["quote", "review", "class"],
  REQUEST_APPROVAL: ["consent", "review", "class"],
  TRACK_OWN_ORDER: ["track", "recover"],
  GET_OWN_BILL: ["bill", "quote", "review", "class"],
  HELP: ["recover", "track", "school"],
};
function reveal(names: string[]) {
  for (const key of names) {
    const target = Array.from(
      document.querySelectorAll<HTMLElement>("[data-guide]"),
    ).find((el) => el.dataset.guide === key);
    if (!target) continue;
    for (
      let parent = target.parentElement;
      parent;
      parent = parent.parentElement
    ) {
      if (parent instanceof HTMLDetailsElement) parent.open = true;
    }
    if (target.tabIndex < 0) target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "center" });
    return true;
  }
  return false;
}
export function TaskGuide({
  tabs,
  open,
}: {
  tabs?: string[];
  open?: (tab: string) => void;
}) {
  const [text, write] = useState(""),
    [result, set] = useState<any>(),
    [error, fail] = useState(""),
    [busy, spin] = useState(false);
  const seq = useRef(0);
  const guest = !tabs;
  async function lookup() {
    const request = ++seq.current;
    spin(true);
    fail("");
    set(undefined);
    try {
      const data = await call(guest ? "guestGuide" : "staffGuide", {
        body: { phrase: text },
      });
      if (request !== seq.current) return;
      if (tabs && !tabs.includes(data.target))
        fail("Use an available menu item for this location.");
      else set(data);
    } catch (e: any) {
      if (request === seq.current)
        fail(
          e.code === "OUT_OF_SCOPE"
            ? "I can only help with NAVIN BHARATI BOOK HOUSE orders and services."
            : e.code === "FORBIDDEN"
              ? "This task is unavailable for your role."
              : "Help unavailable. Use the usual controls. No order was changed.",
        );
    } finally {
      if (request === seq.current) spin(false);
    }
  }
  return (
    <details className="box">
      <summary>{guest ? "Order help" : "Find a task"}</summary>
      <p>
        {guest
          ? "Try “track my order”, “भाषा चुनें” or “আমার বিল”."
          : "Enter a menu name or a short task such as “stock count”, “बिल बनाएं” or “বই ফেরত”."}{" "}
        Leave out personal information, IDs and passwords.
      </p>
      <label>
        {guest ? "Order question" : "Task name"}
        <input
          autoComplete="off"
          maxLength={80}
          value={text}
          onChange={(e) => {
            seq.current++;
            set(undefined);
            fail("");
            spin(false);
            write(e.target.value);
          }}
        />
      </label>
      <button type="button" disabled={busy || !text.trim()} onClick={lookup}>
        Find guidance
      </button>
      {error && <p role="alert">{error}</p>}
      {result && (
        <section role="status">
          {guest ? (
            <>
              <p>{result.target}</p>
              <button
                type="button"
                onClick={() => {
                  if (!reveal(guestTargets[result.intent] ?? []))
                    fail(
                      "Select a school and class or recover an order first.",
                    );
                }}
              >
                Show me on this page
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (tabs?.includes(result.target)) {
                  open?.(result.target);
                  requestAnimationFrame(() => {
                    if (!reveal([result.intent])) {
                      const observer = new MutationObserver(() => {
                        if (reveal([result.intent])) observer.disconnect();
                      });
                      observer.observe(document.body, {
                        childList: true,
                        subtree: true,
                      });
                      setTimeout(() => observer.disconnect(), 1500);
                    }
                  });
                }
                set(undefined);
                write("");
              }}
            >
              Go to {result.target}
            </button>
          )}
          <small>
            Guidance only. Use the regular form to confirm any change.
          </small>
        </section>
      )}
    </details>
  );
}
