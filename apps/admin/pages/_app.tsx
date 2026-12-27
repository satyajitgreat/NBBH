import type { AppProps } from "next/app";
import Head from "next/head";
import "../../../packages/ui/bookhouse.css";
import "../fulfilment.css";
import "../workflow.css";
import "../desk.css";
import "../bookshop.css";
import "../receipt.css";
import "../quotation.css";
export default function App({ Component, pageProps }: AppProps) {
  return (
    <>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex,nofollow" />
        <title>Staff desk | Navin Bharati Book House</title>
      </Head>
      <a href="#main" className="skip-link no-print">Skip to staff desk</a>
      <Component {...pageProps} />
    </>
  );
}
