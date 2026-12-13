import { defineHandler } from "nitro";
import { account, grantResponse } from "../../../src/features/auth/oauth.server";

export default defineHandler((event) => grantResponse(account(event.req), event.req));
