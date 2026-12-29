import { requireExplicitAction } from "./explicitAction";
import React from "react";
import type { FamilyGroup } from "../../packages/family-pickup";
import { Lines } from "../../packages/ui/shared";

type Release = {
  proof: string;
  skuIds: string[];
  childNumber?: number;
  bagIds?: string[];
};

export function FamilyRelease({
  groups,
  scannedCode,
  release,
  warn,
}: {
  groups: FamilyGroup[];
  scannedCode?: string;
  release: (body: Release) => void;
  warn: (message: string) => void;
}) {
  return (
    <div className="stack">
      {groups.map(
        ({
          childNumber,
          classLabel,
          language2,
          language3,
          sealCount,
          items,
        }) => (
          <form
            className="stack"
            key={JSON.stringify([childNumber, sealCount, items])}
            onKeyDown={requireExplicitAction}
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              const skuIds = childNumber
                ? items.map((i) => i.skuId)
                : form.getAll("sku").map(String);
              if (!skuIds.length)
                return warn("Select at least one title to release.");
              if (!scannedCode) e.currentTarget.reset();
              release({
                proof:
                  scannedCode ?? String(form.get("proof")).trim().toLowerCase(),
                skuIds,
                ...(childNumber && { childNumber }),
                ...(sealCount > 0 && {
                  bagIds: form.getAll("seal").map((v) => String(v).trim()),
                }),
              });
            }}
          >
            {(scannedCode || childNumber) && (
              <h3>
                {childNumber && "Child " + childNumber + " · "}
                {["Class " + classLabel, language2, language3]
                  .filter(Boolean)
                  .join(" · ")}
              </h3>
            )}
            {Array.from({ length: sealCount }, (_, i) => (
              <label key={i}>
                {childNumber
                  ? "Scan bag for child " + childNumber
                  : "Scan sealed bag for child " + (i + 1)}
                <input name="seal" required autoComplete="off" />
              </label>
            ))}
            {childNumber ? (
              <Lines items={items} />
            ) : (
              <>
                <b>
                  {sealCount
                    ? "Confirm every item in the sealed sets"
                    : "Select items being released now"}
                </b>
                {items.map((i) => (
                  <label className="actions" key={i.skuId}>
                    <input
                      type="checkbox"
                      name="sku"
                      value={i.skuId}
                      required={sealCount > 0}
                    />
                    {i.quantity} × {i.title}
                    {i.edition && " · " + i.edition}
                  </label>
                ))}
              </>
            )}
            {!scannedCode && (
              <label>
                {childNumber
                  ? "Pickup code for child " + childNumber
                  : "Pickup code"}
                <input
                  name="proof"
                  autoComplete="off"
                  minLength={6}
                  maxLength={64}
                  required
                />
              </label>
            )}
            <button>
              {childNumber
                ? "Release child " + childNumber
                : "Verify and release"}
            </button>
          </form>
        ),
      )}
      {groups.length > 1 && (
        <p>Ask for a fresh pickup code after each release.</p>
      )}
    </div>
  );
}
