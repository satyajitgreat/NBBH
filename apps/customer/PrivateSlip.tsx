import {useText} from "./Language";
import React, { useState } from "react";

export function savedOrderId(value: unknown): string | null {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
    ? value.toLowerCase() : null;
}

export function slipFields(data: FormData) {
  const field = (key: string) =>
    String(data.get(key) ?? "")
      .trim()
      .toLowerCase()
      .replace(/\s/g, "");
  return { id: field("id"), secret: field("secret") };
}

export function PrivateSlip({ id, secret }: { id: string; secret: string }) {
  const t=useText();
  const [stage, set] = useState<"copy" | "check" | "done">("copy");
  const [error, fail] = useState(false);
  return (
    <details className="no-print">
      <summary>{t("Save your private restore secret")}</summary>
      {stage === "copy" && (
        <>
          <p>
            {t("Keep this separate from your pickup code. It disappears when you leave this page.")}
          </p>
          <b style={{ overflowWrap: "anywhere" }}>{secret}</b>
          <p>
            {t("No phone or printer? Copy the order reference and the following groups onto a private slip. Write once and keep it yourself. Never leave a copy at the desk.")}
          </p>
          <code style={{ overflowWrap: "anywhere" }}>
            {secret.match(/.{1,4}/g)?.join(" ")}
          </code>
          <button type="button" onClick={() => set("check")}>
            {t("Check my handwritten slip")}
          </button>
        </>
      )}
      {stage === "check" && (
        <form
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            const fields = slipFields(new FormData(e.currentTarget));
            e.currentTarget.reset();
            if (fields.id === id && fields.secret === secret) {
              set("done");
              fail(false);
            } else fail(true);
          }}
        >
          <p>
            {t("Enter the details from your paper. This check stays on this device.")}
          </p>
          <label>
            {t("Reference on slip")}
            <input name="id" required autoComplete="off" spellCheck={false} />
          </label>
          <label>
            {t("Secret on slip")}
            <input
              name="secret"
              type="password"
              required
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <button type="submit">{t("Verify my slip")}</button>
          {error && (
            <p role="alert">
              {t("The details did not match. Check the paper before leaving.")}
            </p>
          )}
        </form>
      )}
      {stage === "done" && (
        <p role="status">
          {t("Slip verified. Use Recover an existing order to return. Replace this slip after each recovery. Clear the family session before leaving a shared device.")}
        </p>
      )}
      {stage !== "copy" && (
        <button
          type="button"
          onClick={() => {
            set("copy");
            fail(false);
          }}
        >
          {t("Show private slip again")}
        </button>
      )}
    </details>
  );
}
