import React, { useState } from "react";
import {
  choices,
  simulate,
  startScenario,
} from "../../packages/checkout-rehearsal";
import { money } from "../../packages/ui/shared";
const labels: Record<string, string> = {
  start: "Start test payment",
  decline: "Decline payment",
  retry: "Try a new payment",
  capture: "Confirm test payment",
  pack: "Pack parcel",
  dispatch: "Send with test courier",
  fail: "Delivery failed",
  redispatch: "Retry delivery",
  deliver: "Confirm delivery",
  return: "Return to warehouse",
  inspect: "Confirm return inspection",
  cancel: "Cancel order",
  refund: "Confirm full refund",
};
export function CheckoutRehearsal({ amount }: { amount: number }) {
  const fee = 5000;
  const [s, set] = useState(() => startScenario(amount, fee));
  const [note, report] = useState("");
  return (
    <details className="box stack">
      <summary>Test online payment and home delivery</summary>
      <p>
        Simulation only. This browser uses the selected set price and a sample
        ₹50 delivery fee. Nothing is charged, booked or posted to the ERP.
        Changing the list resets this test.
      </p>
      <div className="shopNumbers">
        {[
          ["Test total", s.due],
          ["Captured", s.charged],
          ["Refunded", s.refunded],
          ["Net", s.charged - s.refunded],
        ].map(([key, value]) => (
          <div key={key}>
            <small>{key}</small>
            <b>{money(Number(value))}</b>
          </div>
        ))}
      </div>
      <p role="status">
        Test state · {s.step.replaceAll("_", " ")} · Attempt {s.attempt}
      </p>
      <div className="actions">
        {choices(s).map((action) => (
          <button
            key={action}
            onClick={() => {
              set(
                simulate(s, {
                  id: "TEST-" + (s.history.length + 1),
                  action,
                  attempt: s.attempt,
                  amountPaise: s.due,
                }),
              );
              report("");
            }}
          >
            {labels[action]}
          </button>
        ))}
        {s.history.length > 0 && (
          <button
            className="light"
            onClick={() => {
              const unchanged = simulate(s, s.history[s.history.length - 1]);
              if (unchanged === s)
                report("Duplicate ignored. Amounts and status unchanged.");
            }}
          >
            Repeat last event
          </button>
        )}
        <button
          className="light"
          onClick={() => {
            set(startScenario(amount, fee));
            report("");
          }}
        >
          Reset test
        </button>
      </div>
      {note && <p role="status">{note}</p>}
      {s.history.length > 0 && (
        <ol>
          {s.history.map((e) => (
            <li key={e.id}>
              {e.id} · {labels[e.action]}
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}
