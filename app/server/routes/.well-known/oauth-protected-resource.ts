import { defineHandler } from "nitro";
import { resourceMetadata } from "../../../src/features/auth/oauth.server";

export default defineHandler((event) => resourceMetadata(event.req));
