import { randomBytes } from "node:crypto";
import { Icon } from "@iconify/react";
import userIcon from "@iconify-icons/lucide/user";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SiteFrame } from "../../components/pages/SiteFrame";
import { AccountAction } from "../../components/ui/AccountAction";
import appCss from "../../styles/app.css?url";
import { createTripText, UiLanguageProvider } from "../trip/language";
import { type TripLanguage, tripLanguages } from "../trip/model";
import sheet from "./GrantPages.module.css?inline";
import type { GrantEntry } from "./grants.server";

// Account documents do not load JavaScript. Keep both actions available as HTML.
function accountNavigation(label: string) {
  return (
    <>
      <button
        type="button"
        className="icon-button user-menu-trigger"
        popoverTarget="account-menu"
        aria-label={label}
        title={label}
      >
        <Icon icon={userIcon} ssr aria-hidden="true" />
      </button>
      <div id="account-menu" popover="auto" className="user-menu">
        <a href="/auth/account">
          <AccountAction action="keys" />
        </a>
        <form method="post" action="/auth/logout">
          <button type="submit">
            <AccountAction action="logout" />
          </button>
        </form>
      </div>
    </>
  );
}

function language(request: Request): TripLanguage {
  const candidates = (request.headers.get("accept-language") ?? "")
    .split(",")
    .map((part) => {
      const [tag, weight] = part.trim().toLowerCase().split(";");
      return { tag, quality: weight === undefined ? 1 : Number(weight.trim().replace(/^q=/, "")) };
    })
    .filter(({ quality }) => quality > 0 && quality <= 1)
    .sort((a, b) => b.quality - a.quality);
  for (const { tag } of candidates) {
    if (!tag) continue;
    if (/^zh(?:-|$)/.test(tag)) return /^zh-(?:hant|tw|hk|mo)(?:-|$)/.test(tag) ? "zh-TW" : "zh-CN";
    const supported = tripLanguages.find((locale) => locale === tag.split("-", 1)[0]);
    if (supported) return supported;
  }
  return "en";
}

function page(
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
          <style nonce={nonce}>{sheet}</style>
        </head>
        <body data-account={account ? "" : undefined}>
          {account ? (
            <UiLanguageProvider language={lang}>
              <SiteFrame account={accountNavigation(title)}>
                <main>
                  <h1>{title}</h1>
                  {content}
                </main>
              </SiteFrame>
            </UiLanguageProvider>
          ) : (
            <main>
              <header>
                <a href="/">PaceNotes</a>
              </header>
              <h1>{title}</h1>
              {content}
            </main>
          )}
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
        "Content-Security-Policy": `default-src 'none'; base-uri 'none'; frame-ancestors 'none'; style-src 'nonce-${nonce}'; img-src 'self'; form-action 'self'${callbackOrigin ? ` ${callbackOrigin}` : ""}`,
      },
    },
  );
}

export function rejectionPage(
  request: Request,
  status: number,
  message: "grantRejected" | "grantInvalidKey" = "grantRejected",
): Response {
  const lang = language(request);
  const text = createTripText(lang);
  return page(lang, text(message), <a href="/auth/account">{text("grantAccount")}</a>, { status });
}

export function consentPage(
  request: Request,
  path: string,
  client: string,
  redirectUri: string,
): Response {
  const lang = language(request);
  const text = createTripText(lang);
  const callback = new URL(redirectUri);
  return page(
    lang,
    text("grantConsent"),
    <>
      <dl>
        <dt>{text("grantClient")}</dt>
        <dd>
          <bdi>{client}</bdi>
        </dd>
        <dt>{text("grantRedirect")}</dt>
        <dd>
          <code dir="ltr">{callback.host}</code>
        </dd>
      </dl>
      <p>{text("grantPermissions")}</p>
      <form method="post" action={path}>
        <button type="submit" name="decision" value="deny">
          {text("grantDeny")}
        </button>{" "}
        <button type="submit" name="decision" value="allow" data-primary="">
          {text("grantAllow")}
        </button>
      </form>
    </>,
    { callbackOrigin: callback.origin },
  );
}

export function accountPage(
  request: Request,
  entries: GrantEntry[],
  enabled: boolean,
  issued: string | null,
): Response {
  const lang = language(request);
  const text = createTripText(lang);
  const dates = new Intl.DateTimeFormat(lang, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  });
  return page(
    lang,
    text("grantAccount"),
    <>
      {issued && (
        <section aria-labelledby="new-secret">
          <h2 id="new-secret">{text("grantSecret")}</h2>
          <code id="issued-key" dir="ltr">
            {issued}
          </code>
        </section>
      )}
      {enabled ? (
        <details>
          <summary>{text("grantNewKey")}</summary>
          <p>{text("grantKeyScope")}</p>
          <form method="post" action="/auth/account">
            <input type="hidden" name="action" value="create" />
            <label>
              {text("grantName")}
              <input type="text" name="name" maxLength={100} required autoComplete="off" />
            </label>
            <label>
              {text("grantDays")}
              <input type="number" name="days" min="1" max="365" defaultValue="90" required />
            </label>
            <button type="submit" data-primary="">
              {text("grantNewKey")}
            </button>
          </form>
          <p>{text("grantFreshness")}</p>
        </details>
      ) : (
        <p>{text("grantDisabled")}</p>
      )}
      {entries.length > 0 && (
        <section aria-labelledby="credentials">
          <h2 id="credentials">{text("grantCredentials")}</h2>
          <ul>
            {entries.map((entry) => (
              <li key={entry.id}>
                <strong>
                  <bdi>{entry.name}</bdi>
                </strong>
                {entry.redirect_uri && (
                  <div>
                    {text("grantRedirect")}:{" "}
                    <code dir="ltr">{new URL(entry.redirect_uri).host}</code>
                  </div>
                )}
                <div>
                  <time dateTime={new Date(entry.expiresAt).toISOString()}>
                    {text("grantExpires", { date: dates.format(entry.expiresAt) })}
                  </time>
                </div>
                <form method="post" action="/auth/account">
                  <input type="hidden" name="action" value="revoke" />
                  <input type="hidden" name="id" value={entry.id} />
                  <button type="submit">{text("grantRevoke", { name: entry.name })}</button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>,
    { account: true },
  );
}
