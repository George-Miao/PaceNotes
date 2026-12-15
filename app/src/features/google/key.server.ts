export function googleServerKey(): string | null {
  const key = process.env.GOOGLE_MAPS_SERVER_API_KEY;
  return key && key !== process.env.GOOGLE_MAPS_API_KEY ? key : null;
}
