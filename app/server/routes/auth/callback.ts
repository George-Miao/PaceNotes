import { defineHandler } from "nitro";
import { callback } from "../../../src/features/auth/session.server";

export default defineHandler((event) => callback(event.req));
