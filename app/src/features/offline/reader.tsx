import { createRoot } from "react-dom/client";
import { OfflineHome } from "~/components/pages/OfflineHome";
import { IconButtonTooltips } from "~/components/ui/IconButtonTooltips";
import { RouteCacheProvider } from "~/features/routing/context";
import { preferredUiLanguage } from "~/features/trip/browser-language";
import { UiLanguageProvider } from "~/features/trip/language";
import appCss from "~/styles/app.css?url";
import { offlineKey } from "./key";
import { SavedTrip } from "./SavedTrip";
import { listOfflineTrips, loadOfflineTrip } from "./storage";

// Only reached for failed document navigations. No router hydration, server
// loaders, session requests or collaboration client run in this document.
export async function openReader(element: HTMLElement) {
  if (location.pathname === "/offline.html") {
    location.replace("/");
    return;
  }
  const key = offlineKey();
  const root = createRoot(element);
  const retry = () => location.reload();
  const checkSession = () => {
    if (offlineKey() === key) return;
    root.unmount();
    retry();
  };
  window.addEventListener("online", retry);
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) retry();
  });
  document.addEventListener("visibilitychange", checkSession);
  if (key) window.setInterval(checkSession, 30_000);

  const id = location.pathname.split("/")[2];
  const snapshot = id ? await loadOfflineTrip(id, key) : null;
  const content = snapshot ? (
    <SavedTrip snapshot={snapshot} />
  ) : (
    <OfflineHome missing={Boolean(id)} trips={await listOfflineTrips(key)} />
  );
  if (key !== offlineKey()) return retry();
  root.render(
    <UiLanguageProvider language={preferredUiLanguage(Boolean(key))}>
      <link rel="stylesheet" href={appCss} precedence="default" />
      <RouteCacheProvider>{content}</RouteCacheProvider>
      <IconButtonTooltips />
    </UiLanguageProvider>,
  );
}
