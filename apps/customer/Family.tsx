import { useText } from "./Language";
import React from "react";
import { stage } from "./selection";

export function Steps({ state }: { state?: string }) {
  const t = useText();
  const index = stage(state);
  if (state === "EXPIRED" || state === "CANCELLED" || state === "REFUNDED") return null;
  return (
    <ol className="steps" aria-label={t("Order progress")}>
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
          {t(s)}
        </li>
      ))}
    </ol>
  );
}
export function Guide() {
  const t = useText();
  return (
    <div id="collection-guide" className="guide">
      <span className="kicker">{t("Collection guide")}</span>
      <h2>{t("How it works")}</h2>
      <div className="guide-steps">
        <div>
          <b>01</b>
          <h3>{t("Choose your list")}</h3>
          <p>
            {t(
              "Match the school, class and languages. Remove books you own and add any extras.",
            )}{" "}
          </p>
        </div>
        <div>
          <b>02</b>
          <h3>{t("Review your quote")}</h3>
          <p>
            {t(
              "Save your order details. Submit the quote and wait for your school to approve it.",
            )}{" "}
          </p>
        </div>
        <div>
          <b>03</b>
          <h3>{t("Pay and collect")}</h3>
          <p>
            {t(
              "Pay the cashier at school before the deadline. Use your pickup code at the packing desk.",
            )}{" "}
          </p>
        </div>
      </div>
      <details>
        <summary>{t("How do I order for another child?")}</summary>
        <p>{t("For up to five children at one school, open Combined child orders, receipts and refund help. Choose a set and select Include this set and choose another child. Review the quote after the last set.")}</p>
        <p>
          {t(
            "Choose “Switch or add order”, save the current order’s reference and secret, then start another order. Use “Find my order” to see your orders on this device. Clear the family session before sharing your phone.",
          )}{" "}
        </p>
      </details>
      <details>
        <summary>{t("When is my set reserved?")}</summary>
        <p>
          {t(
            "Review the quote and submit it to your school. A reservation starts once staff approve your order. Check the deadline on your order before visiting the desk.",
          )}{" "}
        </p>
      </details>
      <details>
        <summary>{t("Where do I pay and collect my books?")}</summary>
        <p>
          {t(
            "Choose cash at pickup and pay the school cashier before the hold expires. Once your set is packed, generate a pickup code and show it to the collection desk. Generate a new code for any remaining items.",
          )}{" "}
        </p>
      </details>
      <details>
        <summary>{t("How do I return to my order?")}</summary>
        <p>
          {t(
            "Save the order reference and private restore secret when you review the quote. On another device, choose “Recover an existing order” and enter both. Save the new secret after recovery. Keep it private, even at pickup.",
          )}{" "}
        </p>
      </details>
    </div>
  );
}
