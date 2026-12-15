import { createServerFn } from "@tanstack/react-start";
import { authConfig } from "../auth/config.server";
import { googleServerKey } from "../google/key.server";
import { uploadsEnabled } from "../media/config.server";

export type PublicConfig = {
  googleMapsApiKey: string;
  googleMapId: string;
};

export const getPublicConfig = createServerFn({ method: "GET" }).handler(async () => ({
  authEnabled: authConfig() !== null,
  googlePlanner: googleServerKey() !== null,
  uploadsEnabled: uploadsEnabled(),
  googleMapsApiKey: requiredEnvironment("GOOGLE_MAPS_API_KEY"),
  googleMapId: requiredEnvironment("GOOGLE_MAP_ID"),
}));

export function readPublicConfig(): PublicConfig {
  return {
    googleMapsApiKey: readMeta("pacenotes-google-maps-api-key"),
    googleMapId: readMeta("pacenotes-google-map-id"),
  };
}

function requiredEnvironment(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function readMeta(name: string): string {
  if (typeof document === "undefined") return "";
  return document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content ?? "";
}
