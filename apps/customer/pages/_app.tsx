import type { AppProps } from "next/app";
import { Languages, useText } from "../Language";
import Head from "next/head";
import "../../../packages/ui/bookhouse.css";
import "../family.css";
function SkipLink() {
  const t = useText();
  return <a href="#main" className="skip-link no-print">{t("Skip to school order")}</a>;
}
export default function App({ Component, pageProps }: AppProps) {
  return (
    <>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex,nofollow" />
        <meta name="description" content="Find your school's class booklist, review your set and track collection with Navin Bharati Book House." />
        <title>School collection | Navin Bharati Book House</title>
      </Head>
      <Languages><SkipLink/><Component {...pageProps} /></Languages>
    </>
  );
}
