import { defineHandler } from "nitro";
import { login } from "../../../src/features/auth/session.server";

export default defineHandler((event) => login(event.req));
