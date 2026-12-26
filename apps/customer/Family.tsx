import React from "react";
import { stage } from "./selection";

export function Steps({ state }: { state?: string }) {
  const index = stage(state);
  if (state === "EXPIRED" || state === "CANCELLED") return null;
  return (
    <ol className="steps" aria-label="Order progress">
      {["Booklist", "School review", "Payment", "Collection"].map((s, i) => (
        <li
          key={s}
          aria-current={i === index && state !== "CLOSED" ? "step" : undefined}
          className={
            i < index || state === "CLOSED"
              ? "complete"
              : i === index
                ? "current"
                : ""
          }
        >
          <span>{i < index || state === "CLOSED" ? "✓" : i + 1}</span>
          {s}
        </li>
      ))}
    </ol>
  );
}
export function Guide() {
  return (
    <div id="collection-guide" className="guide">
      <span className="kicker">Collection guide</span>
      <h2>How it works</h2>
      <div className="guide-steps">
        <div>
          <b>01</b>
          <h3>Choose your list</h3>
          <p>
            Match the school, class and languages. Remove books you own and add
            any extras.
          </p>
        </div>
        <div>
          <b>02</b>
          <h3>Review your quote</h3>
          <p>
            Save your order details. Submit the quote and wait for your school
            to approve it.
          </p>
        </div>
        <div>
          <b>03</b>
          <h3>Pay and collect</h3>
          <p>
            Pay the cashier at school before the deadline. Use your pickup code
            at the packing desk.
          </p>
        </div>
      </div>
      <details>
        <summary>How do I order for another child?</summary>
        <p>
          Choose “Switch or add order”, save the current order’s reference and
          secret, then start another order. Use “Find my order” to see your
          orders on this device. Clear the family session before sharing your
          phone.
        </p>
      </details>
      <details>
        <summary>When is my set reserved?</summary>
        <p>
          Review the quote and submit it to your school. A reservation starts
          once staff approve your order. Check the deadline on your order before
          visiting the desk.
        </p>
      </details>
      <details>
        <summary>Where do I pay and collect my books?</summary>
        <p>
          Choose cash at pickup and pay the school cashier before the hold
          expires. Once your set is packed, generate a pickup code and show it
          to the collection desk. Generate a new code for any remaining items.
        </p>
      </details>
      <details>
        <summary>How do I return to my order?</summary>
        <p>
          Save the order reference and private restore secret when you review
          the quote. On another device, choose “Recover an existing order” and
          enter both. Save the new secret after recovery. Keep it private, even
          at pickup.
        </p>
      </details>
    </div>
  );
}
