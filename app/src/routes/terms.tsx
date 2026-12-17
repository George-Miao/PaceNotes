import { createFileRoute, useLoaderData } from "@tanstack/react-router";
import { StaticPage } from "~/components/pages/StaticPage";
import { usePreferredUiLanguage } from "~/features/trip/browser-language";
import { createTripText, UiLanguageProvider } from "~/features/trip/language";

export const Route = createFileRoute("/terms")({ component: Terms });

function Terms() {
  const { authEnabled } = useLoaderData({ from: "__root__" });
  const language = usePreferredUiLanguage();
  const text = createTripText(language);
  return (
    <UiLanguageProvider language={language}>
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
    </UiLanguageProvider>
  );
}
