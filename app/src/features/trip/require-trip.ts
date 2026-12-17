import { notFound } from "@tanstack/react-router";

export async function requireTripMetadata<T>(load: () => Promise<T | null>): Promise<T> {
  const metadata = await load();
  if (metadata === null) throw notFound();
  return metadata;
}
