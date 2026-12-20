import { createFileRoute, useLoaderData } from "@tanstack/react-router";
import { TermsPage } from "~/components/pages/StaticPage";
import { usePreferredUiLanguage } from "~/features/trip/browser-language";
import { UiLanguageProvider } from "~/features/trip/language";

export const Route = createFileRoute("/terms")({ component: Terms });

function Terms() {
  const { authEnabled } = useLoaderData({ from: "__root__" });
  return (
    <UiLanguageProvider language={usePreferredUiLanguage()}>
      <TermsPage authEnabled={authEnabled} />
    </UiLanguageProvider>
  );
}
