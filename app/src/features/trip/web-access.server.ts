import { randomBytes } from "node:crypto";
import {
  deleteCookie,
  getCookie,
  getRequest,
  setCookie,
  setResponseHeader,
  setResponseStatus,
} from "@tanstack/react-start/server";
import { authConfig } from "../auth/config.server";
import { offlineCookieName } from "../offline/key";
import { requestLanguage } from "./browser-language";
import { createTripText } from "./language";

export type WebAccess = "unconfigured" | "signed-in" | "anonymous";

async function webSession() {
  const config = authConfig();
  if (!config) {
    // A deployment can switch back to link-only mode between visits.
    for (const secure of [true, false]) {
      const name = offlineCookieName(secure);
      if (getCookie(name)) deleteCookie(name, { secure, path: "/" });
    }
    return undefined;
  }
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
  const account = await getSession(headers);
  if (method === "GET") {
    // This also covers sessions that began before the reader was installed. Never
    // extend the session or expose a credential (or a derivative of one) to JS.
    const secure = config.origin.startsWith("https:");
    const name = offlineCookieName(secure);
    const key = getCookie(name);
    if (account && !/^[a-f0-9]{64}$/.test(key ?? "")) {
      setCookie(name, randomBytes(32).toString("hex"), {
        secure,
        sameSite: "lax",
        path: "/",
        expires: new Date(account.expiresAt),
      });
    } else if (!account && key) {
      deleteCookie(name, { secure, path: "/" });
    }
  }
  return account;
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
