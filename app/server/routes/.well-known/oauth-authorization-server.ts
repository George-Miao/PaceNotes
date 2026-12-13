import { defineHandler } from "nitro";
import { authorizationMetadata } from "../../../src/features/auth/oauth.server";

export default defineHandler((event) => authorizationMetadata(event.req));
