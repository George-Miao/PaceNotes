import { createFileRoute, useLoaderData } from "@tanstack/react-router";
import { PrivacyPage } from "~/components/pages/StaticPage";
import { usePreferredUiLanguage } from "~/features/trip/browser-language";
import { UiLanguageProvider } from "~/features/trip/language";

export const Route = createFileRoute("/privacy")({ component: Privacy });

function Privacy() {
  const { authEnabled } = useLoaderData({ from: "__root__" });
  return (
    <UiLanguageProvider language={usePreferredUiLanguage()}>
      <PrivacyPage authEnabled={authEnabled} />
    </UiLanguageProvider>
  );
}
