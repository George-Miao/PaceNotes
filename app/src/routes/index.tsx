import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { LandingPage } from "~/components/pages/LandingPage";
import { usePreferredUiLanguage } from "~/features/trip/browser-language";
import { UiLanguageProvider } from "~/features/trip/language";
import { getWebAccess } from "~/features/trip/trip.functions";

export const Route = createFileRoute("/")({
  loader: () => getWebAccess(),
  gcTime: 0,
  preloadStaleTime: 0,
  headers: () => ({ "Cache-Control": "private, no-store" }),
  head: () => ({
    meta: [{ name: "robots", content: "index,follow" }],
  }),
  component: Home,
});

function Home() {
  const access = Route.useLoaderData();
  const language = usePreferredUiLanguage(access === "signed-in");
  const router = useRouter();
  useEffect(() => {
    if (access === "unconfigured") return;
    const refresh = () => {
      if (!document.hidden)
        void router.invalidate({ filter: (match) => match.routeId === Route.id });
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [access, router]);
  return (
    <UiLanguageProvider language={language}>
      <LandingPage key={access} access={access} />
    </UiLanguageProvider>
  );
}
