import type { z } from "zod";
import type { RecentTrip } from "~/components/pages/recent-trips";
import type { newTripSchema } from "~/features/trip/model";

function trip(id: string, title: string, openedAt: string): RecentTrip {
  return { id, title, openedAt, href: new URL(`/trips/${id}`, location.origin).href };
}

let scenario: string | undefined;
let recent: RecentTrip[] = [];
let account: RecentTrip[] = [];

export function openLanding(selected: string) {
  scenario = selected;
  recent =
    selected === "Empty"
      ? []
      : [
          trip("storybook-kyoto-weekend", "Kyoto in blossom", "2027-03-08T11:30:00Z"),
          trip("storybook-cycling-tour", "Cycling the Shimanami Kaido", "2027-02-17T09:00:00Z"),
          trip("storybook-family-reunion", "Lake District family reunion", "2027-01-24T14:15:00Z"),
        ];
  account =
    selected === "Combined history"
      ? [
          trip("storybook-zurich-by-train", "Zurich by train", "2027-03-12T10:00:00Z"),
          trip("storybook-kyoto-weekend", "Kyoto in blossom", "2027-03-10T11:30:00Z"),
        ]
      : [];
  return () => {
    scenario = undefined;
    recent = [];
    account = [];
  };
}

export function readRecent() {
  return recent;
}

export function saveRecent(trips: RecentTrip[]) {
  recent = trips;
}

export async function getRecentTrips({ data }: { data: { ids: string[] } }) {
  if (scenario === "Loading") return Promise.withResolvers<never>().promise;
  if (scenario === "Error") throw new Error("Recent trips unavailable");
  return { ids: data.ids, account };
}

export async function forgetRecentTrip({ data }: { data: { id: string } }) {
  account = account.filter(({ id }) => id !== data.id);
}

export async function createTrip({ data }: { data: z.output<typeof newTripSchema> }) {
  if (scenario === "Creating") return Promise.withResolvers<never>().promise;
  if (scenario === "Creation limit") return { error: "rateLimit" } as const;
  if (scenario === "Creation error") throw new Error("Trip could not be created");
  const id = crypto.randomUUID().replaceAll("-", "");
  recent.unshift({
    ...trip(id, data.title, new Date().toISOString()),
    destinationPlaceId: data.destination.placeId,
  });
  return { id };
}

export async function deleteTrip({ data }: { data: { id: string } }) {
  if (scenario === "Deletion error") throw new Error("Trip could not be deleted");
  await forgetRecentTrip({ data });
  recent = recent.filter(({ id }) => id !== data.id);
  return { deleted: true };
}
