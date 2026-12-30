import { useEffect, useRef, useState } from "react";
import { call } from "../../packages/api-client/browser";
import { walkthroughHtml } from "./walkthroughHtml";
import styles from "./studySources.module.css";

export function SavedWalkthrough() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="soft" type="button" onClick={() => setOpen(true)}>
        Saved walkthrough
      </button>
      {open && <Player onClose={() => setOpen(false)} />}
    </>
  );
}

function Player({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  const [file, setFile] = useState<{ html: string; url: string }>();

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let url: string | undefined;
    setFailed(false);
    call("studyWalkthrough", { signal })
      .then(async ({ screens }) => {
        if (signal.aborted) return;
        const html = await walkthroughHtml(screens);
        if (signal.aborted) return;
        url = URL.createObjectURL(
          new Blob([html], { type: "text/html;charset=utf-8" }),
        );
        setFile({ html, url });
      })
      .catch(() => {
        if (!signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [retry]);

  return (
    <dialog
      ref={dialog}
      className={styles.viewer}
      aria-label="Saved walkthrough"
      onCancel={onClose}
    >
      <div className={styles.top}>
        <strong>Saved walkthrough · 12 screens</strong>
        <div className={styles.tools}>
          {file && (
            <a href={file.url} download="NBBH-Study-Room-Replay.html">
              Download offline copy
            </a>
          )}
          <button className="soft" type="button" onClick={onClose}>
            Close walkthrough
          </button>
        </div>
      </div>
      {failed ? (
        <div role="alert">
          Could not load the saved screens. Check your sign-in and connection.{" "}
          <button type="button" onClick={() => setRetry((n) => n + 1)}>
            Retry
          </button>
        </div>
      ) : file ? (
        <iframe
          sandbox="allow-scripts"
          title="Captured recovery stages"
          srcDoc={file.html}
        />
      ) : (
        <p role="status">Loading the CIAAW and PubChem recordings…</p>
      )}
    </dialog>
  );
}
