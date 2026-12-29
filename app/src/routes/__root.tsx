/// <reference types="vite/client" />

import { registerSW } from "virtual:pwa-register";
import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useState } from "react";
import { IconButtonTooltips } from "~/components/ui/IconButtonTooltips";
import { getPublicConfig } from "~/features/config/public-config";
import { UiLanguageContext } from "~/features/trip/ui-language";
import appCss from "~/styles/app.css?url";
import { neutral25 } from "~/styles/palette";

const PageNotFound = lazy(() =>
  import("~/features/trip/route-state").then((m) => ({ default: m.PageNotFound })),
);
const UpdateNotice = lazy(() =>
  import("~/features/trip/route-state").then((m) => ({ default: m.UpdateNotice })),
);

export const Route = createRootRoute({
  loader: () => getPublicConfig(),
  headers: () => ({ Vary: "Cookie, Accept-Language" }),
  head: ({ loaderData }) => ({
    meta: [
      { title: "PaceNotes" },
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "theme-color", content: neutral25 },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "PaceNotes" },
      {
        name: "description",
        content: loaderData?.description,
      },
      { property: "og:title", content: "PaceNotes" },
      { property: "og:type", content: "website" },
      { property: "og:description", content: loaderData?.description },
      { property: "og:site_name", content: "PaceNotes" },
      { property: "og:image", content: "/opengraph.png" },
      { property: "og:image:type", content: "image/png" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      {
        property: "og:image:alt",
        content: loaderData?.logoAlt,
      },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "PaceNotes" },
      { name: "twitter:description", content: loaderData?.description },
      { name: "twitter:image", content: "/opengraph.png" },
      {
        name: "twitter:image:alt",
        content: loaderData?.logoAlt,
      },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/icon.svg", type: "image/svg+xml" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180" },
      { rel: "manifest", href: "/manifest.webmanifest" },
    ],
  }),
  notFoundComponent: () => (
    <Suspense fallback={null}>
      <PageNotFound />
    </Suspense>
  ),
  shellComponent: RootDocument,
});

function RootDocument() {
  const config = Route.useLoaderData();
  return (
    <html lang={config.language}>
      <head>
        <HeadContent />
        <meta name="pacenotes-google-maps-api-key" content={config.googleMapsApiKey} />
        <meta name="pacenotes-google-map-id" content={config.googleMapId} />
      </head>
      <body>
        <UiLanguageContext value={config.language}>
          <Outlet />
          <UpdatePrompt />
        </UiLanguageContext>
        <IconButtonTooltips />
        <Scripts />
      </body>
    </html>
  );
}

function UpdatePrompt() {
  const [update, setUpdate] = useState<(() => Promise<void>) | null>(null);
  useEffect(() => {
    let disposed = false;
    const apply = registerSW({
      onNeedRefresh: () => {
        if (!disposed)
          setUpdate(() => async () => {
            await apply(true);
          });
      },
    });
    return () => {
      disposed = true;
    };
  }, []);
  if (!update) return null;
  return (
    <Suspense fallback={null}>
      <UpdateNotice onDismiss={() => setUpdate(null)} onReload={update} />
    </Suspense>
  );
}
