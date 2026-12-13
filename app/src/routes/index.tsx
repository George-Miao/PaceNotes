import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { LandingPage } from "~/components/pages/LandingPage";
import { preferredUiLanguage } from "~/features/trip/browser-language";
import { UiLanguageProvider } from "~/features/trip/language";
import type { TripLanguage } from "~/features/trip/model";
import { getWebAccess } from "~/features/trip/trip.functions";

export const Route = createFileRoute("/")({
  loader: () => getWebAccess(),
  headers: () => ({ "Cache-Control": "private, no-store" }),
  head: () => ({
    meta: [{ name: "robots", content: "index,follow" }],
  }),
  component: Home,
});

function Home() {
  const access = Route.useLoaderData();
  const [language, setLanguage] = useState<TripLanguage>("en");
  useEffect(() => setLanguage(preferredUiLanguage()), []);
  return (
    <UiLanguageProvider language={language}>
      <LandingPage access={access} />
    </UiLanguageProvider>
  );
}
