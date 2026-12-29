export function googleServerKey(onConflict: "disable" | "reject" = "disable"): string | null {
  const key = process.env.GOOGLE_MAPS_SERVER_API_KEY?.trim();
  if (!key) return null;
  if (key === process.env.GOOGLE_MAPS_API_KEY?.trim()) {
    if (onConflict === "reject") {
      throw new Error("The Google server key must be different from the browser key");
    }
    return null;
  }
  return key;
}
