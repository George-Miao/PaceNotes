import { defineHandler } from "nitro";
import { grantResponse, token } from "../../../src/features/auth/oauth.server";

export default defineHandler((event) => grantResponse(token(event.req)));
