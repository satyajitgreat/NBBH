import React, { useEffect, useRef, useState } from "react";
import { call } from "../../packages/api-client";
import type {
  QuotationResult,
  QuotationInput,
} from "../../packages/contracts/quotation";
import type { SavedOffer } from "../../packages/contracts/schoolCopy";
import { money } from "../../packages/ui/shared";
import { ReceiptLink } from "./ReceiptPreview";

const pct = (n: number) => (n / 100).toFixed(2).replace(/\.00$/, "") + "%";
export function SaveOffer({
  q,
  result,
  onSaved,
}: {
  q: QuotationInput;
  result: QuotationResult;
  onSaved: (copy: SavedOffer) => void;
}) {
  const key = useRef(""),
    lock = useRef(false);
  const [saving, setBusy] = useState(false),
    [saved, setSaved] = useState<SavedOffer>(),
    [error, setError] = useState("");
  if (q.source.kind !== "lists") return null;
  const a = result.proposed;
  async function save() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    key.current ||= crypto.randomUUID();
    try {
      const copy = await call("saveSchoolQuotation", {
        key: key.current,
        body: {
          terms: q,
          expected: {
            salesPaise: result.salesPaise,
            eligiblePaise: result.eligiblePaise,
            commissionPaise: a.commissionPaise,
            grossPaise: result.grossPaise,
            netPaise: a.netPaise,
            prices: result.lines.map((l) => l.pricePaise),
          },
        },
      });
      setSaved(copy);
      onSaved(copy);
    } catch (e: any) {
      setError(
        e.code === "QUOTE_CHANGED"
          ? "Pricing changed. Refresh the booklists and check the figures before saving."
          : e.status === 403
            ? "Administrator verification required. Sign in again."
            : "Save could not be confirmed. Retry to check this quotation.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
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
      <button type="button" onClick={save} disabled={saving || !!saved}>
        {saving
          ? "Saving…"
          : saved
            ? "Saved · " + saved.reference
            : "Save quotation"}
      </button>
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
export function SavedOffers({ latest }: { latest?: SavedOffer }) {
  const [more, setMore] = useState(false),
    [pending, setPending] = useState(false);
  const [previous, setPrevious] = useState<SavedOffer[]>([]),
    [error, setError] = useState(false);
  const [open, setOpen] = useState(false),
    panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const ac = new AbortController();
    call("schoolQuotations", { signal: ac.signal })
      .then((r) => {
        if (!ac.signal.aborted) {
          setPrevious((old) => [
            ...old.filter(
              (x) => !r.items.some((s: SavedOffer) => s.id === x.id),
            ),
            ...r.items,
          ]);
          setMore(r.hasMore);
        }
      })
      .catch(() => {
        if (!ac.signal.aborted) setError(true);
      });
    return () => ac.abort();
  }, []);
  useEffect(() => {
    if (latest) {
      setPrevious((old) => [latest, ...old.filter((x) => x.id !== latest.id)]);
      setOpen(true);
      panel.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [latest]);
  async function older() {
    if (pending || !previous.length) return;
    setError(false);
    setPending(true);
    try {
      const page = await call("schoolQuotations", {
        query: { before: previous[previous.length - 1].id },
      });
      setPrevious((old) => [...old, ...page.items]);
      setMore(page.hasMore);
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }
  const list = previous;
  return (
    <div ref={panel} className="qsCard offerHistory">
      <div className="qsLine">
        <h3>Saved quotations</h3>
        <button
          type="button"
          className="light"
          disabled={!list.length}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open
            ? "Hide"
            : list.length
              ? "View saved (" + list.length + (more ? "+" : "") + ")"
              : "No saved offers"}
        </button>
      </div>
      {error && (
        <p role="alert">Unable to load earlier quotations. Refresh to retry.</p>
      )}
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
                href={"/api/v1/admin/school-quotations/" + s.id + "/school.pdf"}
              >
                Generate school PDF
              </ReceiptLink>
            </div>
          </article>
        ))}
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
