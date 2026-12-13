import { createFileRoute } from "@tanstack/react-router";
import { LandingPage } from "~/components/pages/LandingPage";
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
  return <LandingPage access={Route.useLoaderData()} />;
}
