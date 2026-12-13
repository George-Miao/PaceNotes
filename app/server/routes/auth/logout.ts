import { defineHandler } from "nitro";
import { logout } from "../../../src/features/auth/session.server";

export default defineHandler((event) => logout(event.req));
