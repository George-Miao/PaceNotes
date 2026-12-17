import { defineHandler } from "nitro";
import { gohanAccount } from "../../../src/features/auth/gohan.server";
import { grantResponse } from "../../../src/features/auth/oauth.server";

export default defineHandler((event) => grantResponse(gohanAccount(event.req), event.req));
