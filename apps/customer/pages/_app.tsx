import type { AppProps } from "next/app";
import { Languages } from "../Language";
import Head from "next/head";
import "../../../packages/ui/bookhouse.css";
import "../family.css";
export default function App({ Component, pageProps, router }: AppProps) {
  return (
    <>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex,nofollow" />
        <meta name="description" content="Find your school's class booklist, review your set and track collection with Navin Bharati Book House." />
        <title>School collection | Navin Bharati Book House</title>
      </Head>
      <Languages><a href="#main" className="skip-link no-print">{router.pathname === "/teacher" || router.pathname === "/teacher/replay" ? "Skip to study room" : "Skip to school order"}</a><Component {...pageProps} /></Languages>
    </>
  );
}
