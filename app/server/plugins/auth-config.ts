import { definePlugin } from "nitro";
import { authConfig } from "../../src/features/auth/config.server";

export default definePlugin(() => {
  authConfig();
});
