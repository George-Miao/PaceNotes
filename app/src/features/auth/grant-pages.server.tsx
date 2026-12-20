import { randomBytes } from "node:crypto";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import appCss from "../../styles/app.css?url";
import tokens from "../../styles/tokens.css?inline";
import { gohanConnectable } from "../gohan/config.server";
import { requestLanguage } from "../trip/browser-language";
import { createTripText, UiLanguageProvider } from "../trip/language";
import type { TripLanguage } from "../trip/model";
import accountActions from "./account-actions.js?raw";
import { AccountPage, ConsentPage, ExistingKeys, KeyReceipt, RejectionPage } from "./GrantPages";
import sheet from "./GrantPages.module.css?inline";
import type { GrantEntry } from "./grants.server";

export function page(
  lang: TripLanguage,
  title: string,
  content: ReactNode,
  {
    callbackOrigin,
    status = 200,
    account = false,
  }: {
    callbackOrigin?: string;
    status?: number;
    account?: boolean;
  } = {},
): Response {
  const nonce = randomBytes(16).toString("base64");
  return new Response(
    `<!doctype html>${renderToStaticMarkup(
      <html lang={lang}>
        <head>
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>{`${title} - PaceNotes`}</title>
          <link rel="icon" href="/icon.svg" type="image/svg+xml" />
          {account && <link rel="stylesheet" nonce={nonce} href={appCss} />}
          <style nonce={nonce}>{account ? sheet : tokens + sheet}</style>
        </head>
        <body data-account={account ? "" : undefined}>
          <UiLanguageProvider language={lang}>{content}</UiLanguageProvider>
          {account && <script nonce={nonce}>{accountActions}</script>}
        </body>
      </html>,
    )}`,
    {
      status,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        Pragma: "no-cache",
        // Same-origin form posts must carry a real Origin. Never send the consent URL to the callback.
        "Referrer-Policy": "same-origin",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
        Vary: "Cookie, Accept-Language",
        "Content-Security-Policy": `default-src 'none'; base-uri 'none'; frame-ancestors 'none'; style-src 'nonce-${nonce}'; img-src 'self'; ${account ? `script-src 'nonce-${nonce}'; connect-src 'self'; ` : ""}form-action 'self'${callbackOrigin ? ` ${callbackOrigin}` : ""}`,
      },
    },
  );
}

export function rejectionPage(
  request: Request,
  status: number,
  message: "grantRejected" | "grantInvalidKey" = "grantRejected",
): Response {
  const lang = requestLanguage(request);
  const text = createTripText(lang);
  return page(lang, text(message), <RejectionPage message={message} />, { status });
}

export function consentPage(
  request: Request,
  path: string,
  client: string,
  redirectUri: string,
): Response {
  const lang = requestLanguage(request);
  const text = createTripText(lang);
  const callback = new URL(redirectUri);
  return page(
    lang,
    text("grantConsent"),
    <ConsentPage path={path} client={client} callback={callback} gohan={gohanConnectable()} />,
    { callbackOrigin: callback.origin },
  );
}

export function accountPage(request: Request, entries: GrantEntry[], enabled: boolean): Response {
  const lang = requestLanguage(request);
  const text = createTripText(lang);
  return page(
    lang,
    text("grantApiKey"),
    <AccountPage entries={entries} enabled={enabled} gohan={gohanConnectable()} />,
    { account: true },
  );
}

export function keyResults(request: Request, entries: GrantEntry[], issued: string | null): string {
  return renderToStaticMarkup(
    <UiLanguageProvider language={requestLanguage(request)}>
      <KeyReceipt issued={issued} />
      <ExistingKeys entries={entries} />
    </UiLanguageProvider>,
  );
}
