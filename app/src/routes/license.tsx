import { createFileRoute } from "@tanstack/react-router";
import { StaticPage } from "~/components/pages/StaticPage";
import { usePreferredUiLanguage } from "~/features/trip/browser-language";
import { createTripText, UiLanguageProvider } from "~/features/trip/language";

export const Route = createFileRoute("/license")({ component: License });

function License() {
  const language = usePreferredUiLanguage();
  const text = createTripText(language);
  return (
    <UiLanguageProvider language={language}>
      <StaticPage title={text("siteLicense")} intro={text("licenseIntro")}>
        <p>{text("licenseRights")}</p>
        <p>
          <a href="/LICENSE">{text("licenseFullText")}</a>
        </p>
        <p>{text("licenseWarranty")}</p>
      </StaticPage>
    </UiLanguageProvider>
  );
}
