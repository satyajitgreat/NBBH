import { PrintLanguage } from "./PrintLanguage";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";

// A short till receipt uses only a corner of the printable sheet. Fit the ink,
// including rules and graphics, without modifying the original PDF or print size.
function fitReceipt(source: HTMLCanvasElement, target: HTMLCanvasElement) {
  const { width, height } = source;
  const { data } = source.getContext("2d")!.getImageData(0, 0, width, height);
  let left = width,
    top = height,
    right = -1,
    bottom = -1;
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      if (data[i] >= 245 && data[i + 1] >= 245 && data[i + 2] >= 245) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = y;
    }
  }
  if (right < left) throw new Error("Empty receipt");
  const pad = Math.round(width * 0.017);
  left = Math.max(0, left - pad);
  top = Math.max(0, top - pad);
  const w = (target.width = Math.min(width, right + pad + 1) - left);
  const h = (target.height = Math.min(height, bottom + pad + 1) - top);
  target.getContext("2d")!.drawImage(source, left, top, w, h, 0, 0, w, h);
}

function ReceiptPage({
  pdf,
  number,
  zoom,
  textOnly,
  onAspect,
  school,
}: {
  school: boolean;
  pdf: PDFDocumentProxy;
  number: number;
  zoom: number;
  textOnly: boolean;
  onAspect: (ratio: number) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [text, setText] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let render: RenderTask | undefined;
    async function paint() {
      const page = await pdf.getPage(number);
      if (cancelled) return;
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(
        3,
        Math.sqrt(4_000_000 / (base.width * base.height)),
      );
      const viewport = page.getViewport({ scale });
      const source = document.createElement("canvas");
      source.width = Math.ceil(viewport.width);
      source.height = Math.ceil(viewport.height);
      render = page.render({ canvas: source, viewport, background: "#fff" });
      const [, content] = await Promise.all([
        render.promise,
        page.getTextContent(),
      ]);
      if (cancelled) return;
      const sheet = canvas.current!;
      fitReceipt(source, sheet);
      onAspect(sheet.width / sheet.height);
      setText(
        content.items
          .map((item) =>
            "str" in item ? item.str + (item.hasEOL ? "\n" : "") : "",
          )
          .join(""),
      );
    }
    paint().catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
      render?.cancel();
    };
  }, [pdf, number, onAspect]);
  if (failed)
    return (
      <p role="alert">
        This page could not be rendered. Open the original PDF below.
      </p>
    );
  return (
    <>
      {text === undefined && <p role="status">Rendering {school ? "quotation" : "receipt"}…</p>}
      <canvas
        ref={canvas}
        hidden={textOnly || text === undefined}
        style={{ width: zoom + "%" }}
        aria-label={(school ? "Quotation page " : "Receipt page ") + number}
      />
      {text !== undefined && (
        <pre className={textOnly ? "" : "receiptReader"}>
          {text || "No selectable text on this page."}
        </pre>
      )}
    </>
  );
}

function Preview({ href, dismiss }: { href: string; dismiss: () => void }) {
  const school = href.startsWith("/api/v1/admin/school-quotations/");
  const title = school ? "School quotation" : "Receipt preview";
  const dialog = useRef<HTMLDialogElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [page, go] = useState(1);
  const [aspect, setAspect] = useState(1);
  const [zoom, setZoom] = useState(100);
  const [textOnly, setTextOnly] = useState(false);
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let task: ReturnType<typeof import("pdfjs-dist").getDocument> | undefined;
    async function load() {
      const response = await fetch(href, {
        signal,
        cache: "no-store",
        credentials: "same-origin",
      });
      if (
        !response.ok ||
        !response.headers.get("content-type")?.startsWith("application/pdf")
      ) {
        throw new Error("Receipt unavailable");
      }
      // Load both PDF.js modules from the staff origin only when a receipt opens.
      const [data, reader] = await Promise.all([
        response.arrayBuffer(),
        import("pdfjs-dist"),
      ]);
      if (signal.aborted) return;
      if (typeof window !== "undefined") {
        reader.GlobalWorkerOptions.workerSrc = new URL(
          "pdfjs-dist/build/pdf.worker.min.mjs",
          import.meta.url,
        ).href;
      }
      task = reader.getDocument({
        data,
        useWasm: false,
        disableWorkerRendering: true,
      });
      const document = await task.promise;
      if (!signal.aborted) setPdf(document);
    }
    const timeout = setTimeout(() => {
      controller.abort();
      setFailed(true);
    }, 30000);
    load().catch(() => {
      if (!signal.aborted) setFailed(true);
    }).finally(() => clearTimeout(timeout));
    return () => {
      clearTimeout(timeout);
      controller.abort();
      void task?.destroy();
    };
  }, [href, attempt]);
  const close = () => {
    dialog.current?.close();
    dismiss();
  };
  return (
    <dialog
      className="receiptPreview"
      style={{ "--receipt-ratio": aspect } as CSSProperties}
      ref={dialog}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <div className="receiptTitle">
        <h2>{title}</h2>
        <button type="button" aria-label="Close preview" onClick={close}>
          Close ×
        </button>
      </div>
      {pdf && (
        <>
          <div className="receiptControls">
            <button
              type="button"
              aria-label="Zoom out"
              disabled={textOnly || zoom <= 75}
              onClick={() => setZoom(zoom - 25)}
            >
              −
            </button>
            <button
              type="button"
              aria-label="Fit width"
              title="Reset to fit width"
              disabled={textOnly}
              onClick={() => setZoom(100)}
            >
              {zoom === 100 ? "Fit width" : zoom + "%"}
            </button>
            <button
              type="button"
              aria-label="Zoom in"
              disabled={textOnly || zoom >= 250}
              onClick={() => setZoom(zoom + 25)}
            >
              +
            </button>
            <button type="button" onClick={() => setTextOnly(!textOnly)}>
              {textOnly ? "PDF view" : "Text view"}
            </button>
          </div>
          {pdf.numPages > 1 && (
            <div className="receiptControls">
              <button
                type="button"
                disabled={page === 1}
                onClick={() => go(page - 1)}
              >
                Previous
              </button>
              <span aria-live="polite">
                {page} of {pdf.numPages}
              </span>
              <button
                type="button"
                disabled={page === pdf.numPages}
                onClick={() => go(page + 1)}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
      <div className="receiptSheet" key={page} tabIndex={0}>
        {failed ? (
          <div role="alert">
            <p>
              Couldn’t load the {school ? "quotation" : "receipt"}. Check your staff session and try again.
            </p>
            <button
              type="button"
              onClick={() => {
                setFailed(false);
                retry(attempt + 1);
              }}
            >
              Retry
            </button>
          </div>
        ) : pdf ? (
          <ReceiptPage
            school={school}
            pdf={pdf}
            number={page}
            zoom={zoom}
            textOnly={textOnly}
            onAspect={setAspect}
          />
        ) : (
          <p role="status">Opening {school ? "quotation" : "receipt"}…</p>
        )}
      </div>
      <div className="receiptFiles">
        <a href={href} target="_blank" rel="noopener noreferrer">
          Open original
        </a>
        <a
          className="button"
          download
          href={
            school || href.startsWith("/api/v1/receipts/") ? href + (href.includes("?") ? "&" : "?") + "download=1" : href
          }
        >
          Download PDF
        </a>
      </div>
    </dialog>
  );
}

export function ReceiptLink({
  href: baseHref,
  selectableLanguage = true,
  className,
  children,
}: {
  href: string;
  selectableLanguage?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [lang,setLang] = useState("en");
  const href = baseHref + (lang==="en" ? "" : (baseHref.includes("?") ? "&" : "?")+"lang="+lang);
  const [open, setOpen] = useState(false);
  return (
    <>
      {selectableLanguage && <PrintLanguage value={lang} onChange={setLang}/>}
      <a
        href={href}
        className={className}
        target="_blank"
        rel="noopener noreferrer"
        aria-haspopup="dialog"
        onClick={(event) => {
          if (
            event.button ||
            event.metaKey ||
            event.altKey ||
            event.ctrlKey ||
            event.shiftKey
          )
            return;
          if (typeof HTMLDialogElement === "undefined") return;
          event.preventDefault();
          setOpen(true);
        }}
      >
        {children}
      </a>
      {open &&
        createPortal(
          <Preview key={href} href={href} dismiss={() => setOpen(false)} />,
          document.body,
        )}
    </>
  );
}
