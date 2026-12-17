import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { authConfig } from "../auth/config.server";
import { getSession } from "../auth/session.server";
import { gohanConnectable } from "./config.server";
import { connectedGohan } from "./connection.server";
import type { GohanResult } from "./model";
import { type GohanAccess, GohanError } from "./upstream.server";

export async function browserAccess(request: Request) {
  if (!gohanConnectable()) return null;
  if (request.method === "POST") {
    const origin = request.headers.get("origin");
    if (
      origin !== authConfig()?.origin &&
      !((!origin || origin === "null") && request.headers.get("sec-fetch-site") === "same-origin")
    )
      throw new GohanError("forbidden");
  }
  const session = await getSession(request.headers);
  return session ? connectedGohan(session.id) : null;
}

export async function browse<T>(
  fn: (access: GohanAccess | null) => Promise<T>,
): Promise<GohanResult<T>> {
  setResponseHeader("Cache-Control", "private, no-store");
  try {
    return { ok: true, value: await fn(await browserAccess(getRequest())) };
  } catch (error) {
    return { ok: false, error: error instanceof GohanError ? error.code : "unavailable" };
  }
}

export async function publish<T>(
  userId: number,
  fn: (access: GohanAccess) => Promise<T>,
): Promise<GohanResult<T>> {
  return browse((access) => {
    if (!access || access.user.id !== userId) throw new GohanError("connect");
    return fn(access);
  });
}
