import Head from "next/head";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";
import { BookshopMark } from "../../Bookshop";
import {
  classroomDemo,
  type ClassroomDemo,
} from "../../../../packages/contracts/studySources";
import { RecoveryTour } from "../../../../packages/ui/RecoveryTour";
import room from "../../study/teacher.module.css";

export default function Recovery() {
  const router = useRouter();
  const hi = router.query.lang === "hi";
  const [data, setData] = useState<ClassroomDemo>();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [request, setRequest] = useState(0);
  const title = hi ? "स्रोत जाँच का डेमो" : "Study Room recovery";
  useEffect(() => {
    if (!request) return;
    let stopped = false,
      timer: number | undefined;
    const controller = new AbortController();
    const end = Date.now() + 45000;
    let started: string | undefined;
    async function read(run = false) {
      const timeout = window.setTimeout(() => controller.abort(), 10000);
      try {
        const response = await fetch("/api/teacher-recovery", {
          method: run ? "POST" : "GET",
          credentials: "omit",
          cache: "no-store",
          ...(run
            ? { body: "{}", headers: { "Content-Type": "application/json" } }
            : {}),
          signal: controller.signal,
        });
        if (!response.ok) throw Error();
        const report = classroomDemo.parse(await response.json());
        if (stopped) return;
        if (report.enabled) {
          if (
            !report.test ||
            (started && started !== report.test.outage.started)
          )
            throw Error();
          started = report.test.outage.started;
        }
        setData(report);
        setError(false);
        if (report.test && !report.test.complete) {
          if (Date.now() > end) throw Error();
          timer = window.setTimeout(() => read(), 750);
        } else {
          setBusy(false);
          if (report.cooldown)
            timer = window.setTimeout(
              () =>
                setData((current) => current && { ...current, cooldown: 0 }),
              report.cooldown + 100,
            );
        }
      } catch {
        if (!stopped) {
          setError(true);
          setBusy(false);
          setData(undefined);
        }
      } finally {
        window.clearTimeout(timeout);
      }
    }
    void read(true);
    return () => {
      stopped = true;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [request]);
  return (
    <div className={"family " + room.page} lang={hi ? "hi" : "en"}>
      <Head>
        <title>{title} · Navin Bharati Book House</title>
      </Head>
      <header className={room.bar}>
        <div className={room.inside}>
          <BookshopMark />
          <a
            className={room.back}
            href={"/teacher?class=8&lang=" + (hi ? "hi" : "en")}
          >
            {hi ? "← पढ़ाई कक्ष" : "← Study Room"}
          </a>
        </div>
      </header>
      <main className={room.main} id="main">
        <div className={room.toolbar}>
          <h1 className={room.room}>{title}</h1>
          <a
            className={room.replay}
            href={"/teacher/recovery?lang=" + (hi ? "en" : "hi")}
          >
            {hi ? "English" : "हिन्दी"}
          </a>
        </div>
        <RecoveryTour
          hi={hi}
          test={data?.test}
          disabled={busy || !!data?.cooldown || data?.enabled === false}
          unavailable={!!error || data?.enabled === false}
          onStart={() => {
            setError(false);
            setData(undefined);
            setBusy(true);
            setRequest((n) => n + 1);
          }}
        />
        {error && (
          <p className={room.notice} role="alert">
            {hi
              ? "संपर्क टूट गया। रिकॉर्डिंग देखो या फिर कोशिश करो।"
              : "The live check was interrupted. Retry or play the recording."}
          </p>
        )}
        {data?.enabled === false && (
          <p className={room.notice} role="status">
            {hi
              ? "ऑनलाइन स्रोत बंद हैं। रिकॉर्डिंग उपलब्ध है।"
              : "Online checks are disabled. You can still play the recording."}
          </p>
        )}
        {!!data?.cooldown && data.test?.complete && (
          <p className={room.privacy}>
            {hi
              ? "हर 30 सेकंड में एक नया डेमो चल सकता है।"
              : "A fresh demo can run once every 30 seconds."}
          </p>
        )}
      </main>
    </div>
  );
}
