import { defineHandler } from "nitro";
import { authorize, grantResponse } from "../../../src/features/auth/oauth.server";

export default defineHandler((event) => grantResponse(authorize(event.req), event.req));
