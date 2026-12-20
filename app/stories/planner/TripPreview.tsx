import { type ReactNode, useLayoutEffect } from "react";
import { AnonymousSession } from "~/components/planner/AnonymousSession";
import { Planner } from "~/components/planner/Workspace";
import { RouteCacheProvider } from "~/features/routing/context";
import { editorId, tripId } from "./fixtures";
import { Scenario } from "./session";

export function TripPreview({
  scenario,
  calendar = false,
  children,
}: {
  scenario: string;
  calendar?: boolean;
  children: ReactNode;
}) {
  useLayoutEffect(() => {
    // These are the planner's browser inputs, not TanStack router state.
    const url = new URL(window.location.href);
    const view = url.searchParams.get("view");
    const hash = url.hash;
    const previousTitle = document.title;
    const identity = `pacenotes-tripmate:${tripId}`;
    const sharing = `pacenotes-shared-${tripId}`;
    const viewport = `pacenotes-map-viewport-${tripId}`;
    const saved = [
      identity,
      sharing,
      viewport,
      "pacenotes-recent-trips",
      "pacenotes-ui-language",
    ].map((key) => [key, localStorage.getItem(key)] as const);
    localStorage.removeItem(sharing);
    localStorage.removeItem(viewport);
    localStorage.setItem("pacenotes-ui-language", "en");
    if (scenario === "Join") localStorage.removeItem(identity);
    else {
      const guest = ["Guest", "Empty", "One day"].includes(scenario);
      localStorage.setItem(identity, guest ? "guest" : editorId);
    }
    url.searchParams.set("view", calendar ? "calendar" : "itinerary");
    url.hash = "";
    window.history.replaceState(window.history.state, "", url);
    return () => {
      const current = new URL(window.location.href);
      if (view === null) current.searchParams.delete("view");
      else current.searchParams.set("view", view);
      current.hash = hash;
      window.history.replaceState(window.history.state, "", current);
      document.title = previousTitle;
      for (const [key, value] of saved) {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      }
    };
  }, [scenario, calendar]);
  return (
    <Scenario value={scenario}>
      <RouteCacheProvider>{children}</RouteCacheProvider>
    </Scenario>
  );
}

export function Workspace({
  scenario,
  calendar = false,
  visitor = scenario === "Public",
}: {
  scenario: string;
  calendar?: boolean;
  visitor?: boolean;
}) {
  const visitorTrip = ["Private", "Empty", "Unavailable"].includes(scenario)
    ? `storybook-${scenario.toLowerCase()}-trip`
    : tripId;
  return (
    <TripPreview scenario={scenario} calendar={calendar}>
      {visitor ? (
        <AnonymousSession tripId={visitorTrip} />
      ) : (
        <Planner tripId={tripId} signedIn={scenario !== "Link-only"} />
      )}
    </TripPreview>
  );
}
