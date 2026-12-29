import React, { useEffect, useRef, useState } from "react";
import { call } from "../../packages/api-client/browser";
import type {
  QuotationPreview,
  QuotationInput,
} from "../../packages/contracts/quotation";
import type { SavedOffer, SaveSchoolOffer } from "../../packages/contracts/schoolCopy";
import { money } from "../../packages/ui/shared";
import { ReceiptLink } from "./ReceiptPreview";

const pct = (n: number) => (n / 100).toFixed(2).replace(/\.00$/, "") + "%";
// Keep only the retry UUID, scoped to the signed-in operator and the exact
// reviewed preview. The in-memory fallback also survives forecast edits.
export function quotationAttempts(userId: string) {
  const pending = new Map<string, string>();
  const slot = (digest: string) =>
    "nbbh:pending-offer:" + userId + ":" + digest;
  return {
    begin(digest: string) {
      let key = pending.get(digest);
      if (!key) {
        try {
          const stored = sessionStorage.getItem(slot(digest));
          if (
            stored &&
            /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(stored)
          )
            key = stored;
        } catch {
          /* Storage disabled */
        }
        key ??= crypto.randomUUID();
        pending.set(digest, key);
        try {
          sessionStorage.setItem(slot(digest), key);
        } catch {
          /* Use memory */
        }
      }
      return key;
    },
    confirm(digest: string) {
      pending.delete(digest);
      try {
        sessionStorage.removeItem(slot(digest));
      } catch {
        /* Storage disabled */
      }
    },
  };
}

// The forecast remounts after edits. An uncertain command belongs to the
// simulator session, so restoring exactly the same figures can safely retry it.
export function useQuotationSave(userId: string, onSaved: (copy: SavedOffer) => void) {
  const [attempts] = useState(() => quotationAttempts(userId));
  const lock = useRef(false);
  const [saving, setBusy] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(new Map<string, string>());
  const [last, setLast] = useState<{
    signature: string;
    reference?: string;
    error?: string;
  }>();

  async function save(body: SaveSchoolOffer) {
    if (lock.current) return;
    const signature = JSON.stringify(body);
    const key = attempts.begin(body.expected.previewDigest);
    lock.current = true;
    setBusy(true);
    try {
      const copy = await call("saveSchoolQuotation", { key, body });
      attempts.confirm(body.expected.previewDigest);
      if (unconfirmed.has(signature)) {
        const remaining = new Map(unconfirmed);
        remaining.delete(signature);
        setUnconfirmed(remaining);
      }
      setLast({ signature, reference: copy.reference });
      onSaved(copy);
    } catch (e: any) {
      const error =
        e.code === "QUOTE_CHANGED"
          ? "Pricing changed. Refresh the booklists and check the figures before saving."
          : e.status === 403
            ? "Administrator verification required. Sign in again."
            : e.status === 401
              ? "Your session expired. Sign in again and check Saved quotations before retrying."
              : undefined;
      if (!error) setUnconfirmed(new Map(unconfirmed).set(signature, key));
      setLast({ signature, error });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { saving, save, last, unconfirmed };
}

export function SaveOffer({
  q,
  result,
  command,
}: {
  q: QuotationInput;
  result: QuotationPreview;
  command: ReturnType<typeof useQuotationSave>;
}) {
  if (q.source.kind !== "lists") return null;
  const a = result.proposed;
  const body: SaveSchoolOffer = {
    terms: { ...q, source: q.source },
    expected: {
      previewDigest: result.previewDigest,
      salesPaise: result.salesPaise,
      eligiblePaise: result.eligiblePaise,
      commissionPaise: a.commissionPaise,
      grossPaise: result.grossPaise,
      netPaise: a.netPaise,
      prices: result.lines.map((l) => l.pricePaise),
    },
  };
  const signature = JSON.stringify(body);
  const status = command.last?.signature === signature ? command.last : undefined;
  const retry = command.unconfirmed.has(signature);
  const error = status?.error ?? (retry
    ? "Save could not be confirmed. Retry these exact terms or check Saved quotations before leaving."
    : undefined);
  return (
    <div className="qsCard offerSave">
      <div className="qsLine">
        <h3>School quotation</h3>
        <span className="qsTag">{result.sets} sets</span>
      </div>
      <div className="qsLine">
        <span>
          {pct(a.rateBps)} on {q.basis === "books" ? "books only" : "all items"}
        </span>
        <b>{money(a.commissionPaise)}</b>
      </div>
      <small>
        The school copy shows class prices and the proposed commission. Internal
        calculations stay here. Saving does not send it.
      </small>
      <button
        type="button"
        onClick={() => command.save(body)}
        disabled={command.saving || !!status?.reference}
      >
        {command.saving
          ? "Saving…"
          : status?.reference
            ? "Saved · " + status.reference
            : retry ? "Retry save" : "Save quotation"}
      </button>
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
export function SavedOffers({
  latest,
  open,
  setOpen,
}: {
  latest?: SavedOffer;
  open: boolean;
  setOpen: (value: boolean) => void;
}) {
  const [cursor, setCursor] = useState<string>();
  const more = !!cursor,
    [pending, setPending] = useState(false);
  const [previous, setPrevious] = useState<SavedOffer[]>([]),
    [error, setError] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const [checking, setChecking] = useState(true);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const ac = new AbortController();
    setChecking(true);
    setError(false);
    call("schoolQuotations", { signal: ac.signal })
      .then((r) => {
        if (!ac.signal.aborted) {
          setPrevious((old) => [
            ...old.filter(
              (x) => !r.items.some((s: SavedOffer) => s.id === x.id),
            ),
            ...r.items,
          ]);
          setCursor(r.hasMore ? r.items.at(-1)?.id : undefined);
        }
      })
      .catch(() => {
        if (!ac.signal.aborted) setError(true);
      })
      .finally(() => {
        if (!ac.signal.aborted) setChecking(false);
      });
    return () => ac.abort();
  }, [attempt]);
  useEffect(() => {
    if (latest) {
      setPrevious((old) => [latest, ...old.filter((x) => x.id !== latest.id)]);
      setOpen(true);
    }
  }, [latest, setOpen]);
  useEffect(() => {
    if (open) panel.current?.focus();
  }, [open]);
  async function older() {
    if (pending || !cursor) return;
    setError(false);
    setPending(true);
    try {
      const page = await call("schoolQuotations", {
        query: { before: cursor },
      });
      // Retrying an uncertain save can pin a historical offer above the first page.
      setPrevious((old) => [
        ...old,
        ...page.items.filter((item: SavedOffer) => !old.some((x) => x.id === item.id)),
      ]);
      setCursor(page.hasMore ? page.items.at(-1)?.id : undefined);
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }
  const list = previous;
  return (
    <div
      ref={panel}
      className="qsCard offerHistory"
      role="region"
      aria-label="Saved quotations"
      tabIndex={-1}
    >
      <div className="qsLine">
        <h3>Saved quotations</h3>
        <button
          type="button"
          className="light"
          disabled={!list.length}
          aria-expanded={open}
          aria-controls="saved-school-offers"
          onClick={() => setOpen(!open)}
        >
          {open
            ? "Back to simulator"
            : list.length
              ? "View saved (" + list.length + (more ? "+" : "") + ")"
              : checking
                ? "Checking history…"
                : error
                  ? "History unavailable"
                  : "No saved offers"}
        </button>
      </div>
      {error && (
        <p role="alert">
          Could not load saved quotations.{" "}
          {more && previous.length ? (
            "Try loading older quotations again."
          ) : (
            <button
              type="button"
              disabled={checking}
              onClick={() => retry((n) => n + 1)}
            >
              Retry history
            </button>
          )}
        </p>
      )}
      <div id="saved-school-offers" className="offerList" hidden={!open}>
        {open &&
          list.map((s) => (
            <article key={s.id} className="offerRecord">
              <div className="qsLine">
                <span className="offerRef">{s.reference}</span>
                <span className="qsTag">Saved · Not sent</span>
              </div>
              <div className="qsLine">
                <h3>
                  {s.offer.school} · {s.offer.sets} sets
                  {s.offer.year ? " · " + s.offer.year : ""}
                </h3>
                <span>
                  {new Date(s.issued).toLocaleDateString("en-IN", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                    timeZone: "Asia/Kolkata",
                  })}
                </span>
              </div>
              {s.offer.lines.map((l, i) => (
                <div key={i} className="qsLine">
                  <span>
                    {l.label} · {l.sets} × {money(l.pricePaise)}
                  </span>
                  <b>{money(l.sets * l.pricePaise)}</b>
                </div>
              ))}
              {s.offer.discountPaise > 0 && (
                <div className="qsLine">
                  <span>Discount</span>
                  <b>{money(s.offer.discountPaise)}</b>
                </div>
              )}
              <div className="qsLine qsTotal">
                <span>Quoted value</span>
                <b>{money(s.offer.salesPaise)}</b>
              </div>
              <div className="qsLine">
                <span>
                  School commission · {pct(s.offer.commissionBps)} of{" "}
                  {money(s.offer.eligiblePaise)}{" "}
                  {s.offer.basis === "books" ? "in books" : "in sales"}
                  {s.offer.capPaise !== null
                    ? " · Capped at " + money(s.offer.capPaise)
                    : ""}
                </span>
                <b>{money(s.offer.commissionPaise)}</b>
              </div>
              <div className="qsLine offerFooter">
                <small>School copy · Prices and commission only</small>
                <ReceiptLink
                  className="button offerPdf"
                  selectableLanguage={false}
                  href={
                    "/api/v1/admin/school-quotations/" + s.id + "/school.pdf"
                  }
                >
                  Generate school PDF
                </ReceiptLink>
              </div>
            </article>
          ))}
      </div>
      {open && more && (
        <button
          type="button"
          className="light"
          disabled={pending}
          onClick={older}
        >
          {pending ? "Loading…" : "Load older quotations"}
        </button>
      )}
    </div>
  );
}
