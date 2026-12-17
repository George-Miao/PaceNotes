import { createFileRoute, useLoaderData } from "@tanstack/react-router";
import { StaticPage } from "~/components/pages/StaticPage";
import { usePreferredUiLanguage } from "~/features/trip/browser-language";
import { createTripText, UiLanguageProvider } from "~/features/trip/language";

export const Route = createFileRoute("/privacy")({ component: Privacy });

function Privacy() {
  const { authEnabled } = useLoaderData({ from: "__root__" });
  const language = usePreferredUiLanguage();
  const text = createTripText(language);
  return (
    <UiLanguageProvider language={language}>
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
    </UiLanguageProvider>
  );
}
