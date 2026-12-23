import { getRequest, setResponseHeader, setResponseStatus } from "@tanstack/react-start/server";
import { authConfig } from "../auth/config.server";
import { requestLanguage } from "./browser-language";
import { createTripText } from "./language";

export type WebAccess = "unconfigured" | "signed-in" | "anonymous";

async function webSession() {
  const config = authConfig();
  if (!config) return undefined;
  setResponseHeader("Cache-Control", "private, no-store");
  const { headers, method } = getRequest();
  if (method === "POST") {
    const origin = headers.get("origin");
    // Browsers may suppress Origin on a no-referrer trip page. Fetch Metadata still
    // distinguishes an actual same-origin request from a sibling subdomain or site.
    if (
      origin !== config.origin &&
      !((origin === null || origin === "null") && headers.get("sec-fetch-site") === "same-origin")
    ) {
      setResponseStatus(403);
      throw new Error(createTripText(requestLanguage(getRequest()))("webSignIn"));
    }
  }
  const { getSession } = await import("../auth/session.server");
  return getSession(headers);
}

export async function webAccess(): Promise<WebAccess> {
  const account = await webSession();
  return account === undefined ? "unconfigured" : account ? "signed-in" : "anonymous";
}

export async function requireWebEditor() {
  const account = await webSession();
  if (account === null) {
    setResponseStatus(401);
    throw new Error(createTripText(requestLanguage(getRequest()))("webSignIn"));
  }
  return account;
}
