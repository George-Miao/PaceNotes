import { dirname, resolve } from "node:path";
import type { StorybookConfig } from "@storybook/react-vite";
import { mergeConfig } from "vite";

const root = resolve(import.meta.dirname, "..");
const src = resolve(root, "src");

// Match resolved modules, not basenames. Relative imports and ~/ imports must share one fixture.
const fixtures = new Map(
  Object.entries({
    "components/pages/recent-trips": "pages/actions",
    "features/collaboration/use-trip-document": "planner/session",
    "features/config/public-config": "config",
    "features/expense/exchange.functions": "expenses/payment",
    "features/expense/payment.functions": "expenses/payment",
    "features/expense/rebase.functions": "planner/session",
    "features/gohan/gohan.functions": "gohan/actions",
    "features/google/google": "places/google",
    "features/google/planner.functions": "places/routing",
    "features/google/weather-location": "planner/weather",
    "features/media/client": "media/client",
    "features/media/media.functions": "media/client",
    "features/routing/routes.functions": "places/routing",
    "features/trip/trip.functions": "trips",
    "features/weather/daily": "planner/weather",
  }).map(([from, to]) => [resolve(src, from), resolve(root, `stories/${to}.ts`)]),
);

export default {
  framework: { name: "@storybook/react-vite", options: { builder: { viteConfigPath: null } } },
  stories: ["../stories/**/*.stories.tsx"],
  storySorts: [{ order: ["Design Token", "Components", "Views"], method: "alphabetical" }],
  staticDirs: ["../public", { from: "../public/icon.svg", to: "/favicon.svg" }],
  previewHead: (head) => `${head}<link rel="icon" type="image/svg+xml" href="./icon.svg" />`,
  typescript: { reactDocgen: false },
  core: { disableTelemetry: true },
  viteFinal(config) {
    const aliases = {
      "~": src,
      "@googlemaps/markerclusterer": resolve(root, "stories/places/clusterer.ts"),
    };
    config.plugins = [
      ...(config.plugins ?? []),
      {
        name: "pacenotes-offline-fixtures",
        enforce: "pre",
        resolveId(id, importer) {
          if (!importer || !(id.startsWith(".") || id.startsWith("/"))) return;
          const target = resolve(dirname(importer), id).replace(/\.tsx?$/, "");
          const fixture = fixtures.get(target);
          if (fixture) return fixture;
          if (target.startsWith(`${src}/`) && /\.(server|functions)$/.test(target)) {
            this.error(`Missing isolated Storybook adapter for ${target}`);
          }
        },
      },
    ];
    return mergeConfig(config, { resolve: { alias: aliases } });
  },
} satisfies StorybookConfig;
