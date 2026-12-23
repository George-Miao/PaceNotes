export { createTrip, deleteTrip, forgetRecentTrip, getRecentTrips } from "./pages/actions";
export { getPublicItinerary } from "./planner/public";

const publicTrips = new Set<string>();

export function resetTripAccess() {
  publicTrips.clear();
}

export async function getTripMetadata({ data }: { data: { id: string } }) {
  return { access: "signed-in", publicItinerary: publicTrips.has(data.id), preview: null };
}

export async function setPublicItinerary({ data }: { data: { id: string; enabled: boolean } }) {
  if (data.enabled) publicTrips.add(data.id);
  else publicTrips.delete(data.id);
  return { enabled: data.enabled };
}
