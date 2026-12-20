export type RecentTrip = {
  id: string;
  title: string;
  destinationPlaceId?: string;
  href: string;
  openedAt: string;
};

const storageKey = "pacenotes-recent-trips";

export function saveRecent(trips: RecentTrip[]) {
  localStorage.setItem(storageKey, JSON.stringify(trips));
}

export function readRecent(): RecentTrip[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    return Array.isArray(stored) ? stored.filter(isRecentTrip) : [];
  } catch {
    return [];
  }
}

function isRecentTrip(value: unknown): value is RecentTrip {
  if (!value || typeof value !== "object") return false;
  const trip = value as Partial<RecentTrip>;
  return (
    typeof trip.id === "string" &&
    /^[A-Za-z0-9_-]{20,32}$/.test(trip.id) &&
    typeof trip.title === "string" &&
    typeof trip.href === "string" &&
    isTripHref(trip.href, trip.id) &&
    typeof trip.openedAt === "string" &&
    Number.isFinite(Date.parse(trip.openedAt))
  );
}

function isTripHref(href: string, id: string): boolean {
  try {
    const url = new URL(href, location.origin);
    return url.origin === location.origin && url.pathname === `/trips/${id}`;
  } catch {
    return false;
  }
}
