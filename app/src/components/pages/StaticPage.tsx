import type { ReactNode } from "react";
import { Brand } from "~/components/ui/Brand";
import { useTripText } from "~/features/trip/language";

function StaticPage({
  title,
  intro,
  children,
}: {
  title: string;
  intro: string;
  children: ReactNode;
}) {
  const text = useTripText();
  return (
    <main className="static-page">
      <header className="site-header">
        <Brand />
        <a href="/">{text("webBackHome")}</a>
      </header>
      <article>
        <span className="eyebrow">PaceNotes</span>
        <h1>{title}</h1>
        <p className="lead">{intro}</p>
        {children}
      </article>
      <footer className="site-footer">
        <a href="/privacy">{text("sitePrivacy")}</a>
        <a href="/terms">{text("siteTerms")}</a>
        <a href="/license">{text("siteLicense")}</a>
      </footer>
    </main>
  );
}

export function LicensePage() {
  const text = useTripText();
  return (
    <StaticPage title={text("siteLicense")} intro={text("licenseIntro")}>
      <p>{text("licenseRights")}</p>
      <p>
        <a href="/LICENSE">{text("licenseFullText")}</a>
      </p>
      <p>{text("licenseWarranty")}</p>
    </StaticPage>
  );
}

export function PrivacyPage({ authEnabled }: { authEnabled: boolean }) {
  const text = useTripText();
  return (
    <StaticPage
      title={text("sitePrivacy")}
      intro={text(authEnabled ? "webAccountPrivacy" : "webLinkPrivacy")}
    >
      <h2>{text("webTripData")}</h2>
      <p>{text("webTripDataDetail")}</p>
      {authEnabled ? <p>{text("webPrivateSharing")}</p> : null}
      <h2>{text("webBrowserData")}</h2>
      <p>{text("webBrowserDataDetail")}</p>
      <h2>{text("webMapsPlatform")}</h2>
      <p>{text("webMapsPrivacy")}</p>
      <h2>{text("webMotis")}</h2>
      <p>{text("webMotisPrivacy")}</p>
      <h2>{text("weather")}</h2>
      <p>{text("webWeatherPrivacy")}</p>
      <h2>{text("webLogs")}</h2>
      <p>{text("webLogsDetail")}</p>
    </StaticPage>
  );
}

export function TermsPage({ authEnabled }: { authEnabled: boolean }) {
  const text = useTripText();
  return (
    <StaticPage title={text("siteTerms")} intro={text("termsIntro")}>
      <h2>{text("termsLinks")}</h2>
      <p>
        {text(authEnabled ? "webEditors" : "webLinkEditors")} {text("termsSensitiveData")}
      </p>
      {authEnabled ? <p>{text("webPrivateSharing")}</p> : null}
      <h2>{text("termsServices")}</h2>
      <p>{text("termsServicesDetail")}</p>
      <h2>{text("termsWarranty")}</h2>
      <p>{text("termsCheckDetails")}</p>
      <h2>{text("siteSource")}</h2>
      <p>{text("termsSource")}</p>
    </StaticPage>
  );
}
