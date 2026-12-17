import { z } from "zod";
import { gohanOrigin } from "./config.server";
import type { GohanFailure } from "./model";

export class GohanError extends Error {
  constructor(readonly code: GohanFailure) {
    super(code);
  }
}

export function origin(): string {
  const value = gohanOrigin();
  if (!value) throw new GohanError("disabled");
  return value;
}

export type GohanAccess = {
  connectionId: string;
  user: { id: number; name: string };
  token: string;
};

type Mutation = {
  method: "POST" | "PUT" | "DELETE" | "PATCH";
  body?: Record<string, unknown>;
};

// A revoked bearer silently becomes anonymous on public Gohan instances. Never
// show a personal wishlist or offer publication based on that response.
export async function member(token: string) {
  const { user, access } = await api(token, "/api/me", me);
  if (!user) throw new GohanError("connect");
  if (access?.status !== "ok") throw new GohanError("forbidden");
  return { user, admin: access.admin };
}

const me = z.object({
  user: z.object({ id: z.int(), name: z.string().min(1) }).nullable(),
  access: z.object({ status: z.string(), admin: z.boolean() }).nullable(),
});

export async function upstream(
  token: string | null,
  path: string,
  mutation?: Mutation,
): Promise<Response> {
  const target = origin() + path;
  const headers = new Headers();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  let body: string | null = null;
  if (mutation?.body) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(mutation.body);
  }
  let response: Response;
  try {
    response = await fetch(target, {
      headers,
      method: mutation?.method ?? "GET",
      body,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(mutation ? 30000 : 10000),
    });
  } catch {
    throw new GohanError(mutation ? "uncertain" : "unavailable");
  }
  if (response.ok) return response;
  void response.body?.cancel().catch(() => {});
  switch (response.status) {
    case 401:
      throw new GohanError("connect");
    case 403:
      throw new GohanError("forbidden");
    case 404:
      throw new GohanError("missing");
    case 409:
      throw new GohanError("conflict");
    case 429:
      throw new GohanError("quota");
    case 400:
    case 413:
    case 415:
    case 422:
      throw new GohanError("invalid");
    default:
      throw new GohanError(mutation ? "uncertain" : "unavailable");
  }
}

export async function api<T>(
  token: string | null,
  path: string,
  schema: z.ZodType<T>,
  mutation?: Mutation,
): Promise<T> {
  const response = await upstream(token, path, mutation);
  const data = schema.safeParse(await response.json().catch(() => null));
  if (!data.success) throw new GohanError(mutation ? "uncertain" : "unavailable");
  return data.data;
}
