import { resolve } from "node:path";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig, loadEnv } from "vite";
import { type ManifestOptions, VitePWA } from "vite-plugin-pwa";
import { authConfig } from "./src/features/auth/config.server.ts";
import { gohanConnectable } from "./src/features/gohan/config.server.ts";
import { createTripText } from "./src/features/trip/language.tsx";
import { tripLanguages } from "./src/features/trip/model.ts";
import { neutral25, neutral50 } from "./src/styles/palette.ts";

const text = createTripText("en");
const icon = { src: "/icon-192.png", sizes: "192x192", type: "image/png" };
const manifest = {
  name: "PaceNotes",
  short_name: "PaceNotes",
  description: text("siteDescription"),
  description_localized: Object.fromEntries(
    tripLanguages.map((language) => [language, createTripText(language)("siteDescription")]),
  ),
  theme_color: neutral25,
  background_color: neutral50,
  display: "standalone",
  orientation: "any",
  lang: "en",
  dir: "ltr",
  categories: ["travel", "productivity"],
  prefer_related_applications: false,
  id: "/",
  scope: "/",
  start_url: "/",
  icons: [
    { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    { ...icon, purpose: "any" },
    { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { ...icon, src: "/icon-maskable-192.png", purpose: "maskable" },
    { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
  shortcuts: [
    { name: text("webCreateTitle"), url: "/#create", icons: [icon] },
    { name: text("webRecent"), url: "/#recent-title", icons: [icon] },
  ],
  screenshots: [
    {
      src: "/calendar.png",
      sizes: "1440x900",
      type: "image/png",
      form_factor: "wide",
      label: text("calendar"),
    },
    {
      src: "/itinerary.png",
      sizes: "432x864",
      type: "image/png",
      form_factor: "narrow",
      label: text("itinerary"),
    },
  ],
} satisfies Partial<ManifestOptions> & { description_localized: Record<string, string> };

export default defineConfig({
  environments: {
    client: {
      build: {
        manifest: true,
        rolldownOptions: {
          output: {
            codeSplitting: {
              groups: [{ name: "router", test: /\/@tanstack\/(react-router|router-core)\// }],
            },
          },
        },
      },
    },
  },
  server: {
    host: "0.0.0.0",
    port: 3000,
  },
  resolve: {
    tsconfigPaths: true,
  },
  plugins: [
    {
      name: "pacenotes:dev-auth",
      apply: "serve",
      enforce: "pre",
      config({ root, envDir }, { mode }) {
        // Nitro copies process.env into its dev worker during its own config hook.
        const dir = envDir === false ? false : resolve(root ?? ".", envDir ?? ".");
        Object.assign(
          process.env,
          loadEnv(mode, dir, ["PACENOTES_AUTH_", "PACENOTES_OIDC_", "PACENOTES_GOHAN_"]),
        );
        authConfig();
        gohanConnectable();
      },
    },
    tanstackStart({ srcDirectory: "src" }),
    viteReact(),
    VitePWA({
      outDir: ".output/public",
      integration: { closeBundleOrder: "pre" },
      registerType: "prompt",
      strategies: "generateSW",
      manifest,
      workbox: {
        globPatterns: ["**/*.{js,css,woff2,svg,ico}"],
        navigateFallback: null,
        runtimeCaching: [],
      },
    }),
    {
      name: "pacenotes:dev-manifest",
      apply: "serve",
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          if (request.url?.split("?")[0] !== "/manifest.webmanifest") return next();
          response.setHeader("Content-Type", "application/manifest+json");
          response.end(JSON.stringify(manifest));
        });
      },
    },
    nitro({
      compressPublicAssets: true,
      features: { websocket: true },
      serverDir: "server",
    }),
  ],
});
