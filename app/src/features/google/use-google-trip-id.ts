import { useLoaderData, useParams } from "@tanstack/react-router";

export function useGoogleTripId(recentTripId?: string) {
  const { googlePlanner } = useLoaderData({ from: "__root__" });
  const { tripId } = useParams({ strict: false });
  return googlePlanner ? (recentTripId ?? tripId) : undefined;
}
