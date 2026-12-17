import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    environment: "node",
    env: { PACENOTES_GOOGLE_CACHE_URL: "" },
    include: ["src/**/*.test.ts"],
  },
});
