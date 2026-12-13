import { defineHandler } from "nitro";
import { getRequestIP } from "nitro/h3";
import { grantResponse, register } from "../../../src/features/auth/oauth.server";

export default defineHandler((event) => {
  const address =
    event.runtime?.node?.req.socket?.remoteAddress ?? getRequestIP(event) ?? "unknown";
  return grantResponse(register(event.req, address));
});
