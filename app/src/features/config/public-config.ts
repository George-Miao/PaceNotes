import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { authConfig } from "../auth/config.server";
import { gohanConnectable, gohanOrigin } from "../gohan/config.server";
import { googleServerKey } from "../google/key.server";
import { uploadsEnabled } from "../media/config.server";
import { requestLanguage } from "../trip/browser-language";
import { createTripText } from "../trip/language";

export type PublicConfig = {
  googleMapsApiKey: string;
  googleMapId: string;
};

export const getPublicConfig = createServerFn({ method: "GET" }).handler(() => {
  const language = requestLanguage(getRequest());
  const text = createTripText(language);
  return {
    language,
    description: text("siteDescription"),
    logoAlt: text("siteLogoAlt"),
    authEnabled: authConfig() !== null,
    gohanEnabled: gohanOrigin() !== null,
    gohanConnectable: gohanConnectable(),
    googlePlanner: googleServerKey("reject") !== null,
    uploadsEnabled: uploadsEnabled(),
    googleMapsApiKey: requiredEnvironment("GOOGLE_MAPS_API_KEY"),
    googleMapId: requiredEnvironment("GOOGLE_MAP_ID"),
  };
});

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
