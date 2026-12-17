import { authConfig } from "./features/auth/config.server.ts";
import { gohanConnectable } from "./features/gohan/config.server.ts";

authConfig();
gohanConnectable();

for (const name of ["GOOGLE_MAPS_API_KEY", "GOOGLE_MAP_ID"]) {
  if (!process.env[name]) throw new Error(`${name} is required`);
}

await import("./migrate/index.mjs");

await import("./server/index.mjs");
