import { createFileRoute } from "@tanstack/react-router";
import { LicensePage } from "~/components/pages/StaticPage";
import { usePreferredUiLanguage } from "~/features/trip/browser-language";
import { UiLanguageProvider } from "~/features/trip/language";

export const Route = createFileRoute("/license")({ component: License });

function License() {
  return (
    <UiLanguageProvider language={usePreferredUiLanguage()}>
      <LicensePage />
    </UiLanguageProvider>
  );
}
