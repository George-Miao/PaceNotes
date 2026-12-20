import type { Preview } from "@storybook/react-vite";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { createContext, type ReactNode, useContext, useLayoutEffect, useState } from "react";
import { IconButtonTooltips } from "~/components/ui/IconButtonTooltips";
import { AmountVisibility } from "~/features/expense/visibility";
import { TripLanguageProvider, UiLanguageProvider } from "~/features/trip/language";
import { getPublicConfig } from "../stories/config";
import { resetTripAccess } from "../stories/trips";
import "~/styles/app.css";

const Contents = createContext<ReactNode>(null);
function Canvas() {
  return useContext(Contents);
}

function newRouter() {
  const root = createRootRoute({ loader: getPublicConfig, component: Canvas });
  const page = createRoute({ getParentRoute: () => root, path: "$" });
  return createRouter({ routeTree: root.addChildren([page]), history: createMemoryHistory() });
}

function Sandbox({
  children,
  theme,
  amounts,
}: {
  children: ReactNode;
  theme: string;
  amounts: string;
}) {
  const [router] = useState(newRouter);
  useLayoutEffect(() => {
    const html = document.documentElement;
    html.dataset.theme = theme;
    return () => {
      delete html.dataset.theme;
    };
  }, [theme]);
  useLayoutEffect(() => {
    // Native account links and forms must never leave the fixture or submit to a real service.
    function stayInPreview(event: Event) {
      if (!(event.target instanceof Element)) return;
      if (event.type === "submit") {
        if (event.target.matches("form[action]")) event.preventDefault();
        return;
      }
      const link = event.target.closest<HTMLAnchorElement>("a[href]");
      if (!link || link.hasAttribute("download") || link.getAttribute("href")?.startsWith("#"))
        return;
      if (
        link.origin === location.origin &&
        (link.protocol === "blob:" || link.pathname.endsWith(".svg"))
      )
        return;
      event.preventDefault();
    }
    const fetch = window.fetch;
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (url.origin === location.origin && url.pathname.startsWith("/auth/")) {
        return Promise.resolve(new Response(null, { status: 403 }));
      }
      return fetch(input, init);
    };
    document.addEventListener("click", stayInPreview);
    document.addEventListener("submit", stayInPreview);
    return () => {
      resetTripAccess();
      document.removeEventListener("click", stayInPreview);
      document.removeEventListener("submit", stayInPreview);
      window.fetch = fetch;
    };
  }, []);
  return (
    <UiLanguageProvider language="en">
      <TripLanguageProvider language="en">
        <AmountVisibility visible={amounts !== "hidden"}>
          <Contents value={children}>
            <RouterProvider router={router} />
          </Contents>
          <IconButtonTooltips />
        </AmountVisibility>
      </TripLanguageProvider>
    </UiLanguageProvider>
  );
}

export default {
  globalTypes: {
    theme: {
      description: "Color scheme",
      toolbar: {
        title: "Theme",
        icon: "paintbrush",
        dynamicTitle: true,
        items: [
          { value: "system", title: "System" },
          { value: "light", title: "Light" },
          { value: "dark", title: "Dark" },
        ],
      },
    },
    amounts: {
      description: "Amount visibility",
      toolbar: {
        title: "Amounts",
        icon: "eye",
        dynamicTitle: true,
        items: [
          { value: "visible", title: "Amounts visible" },
          { value: "hidden", title: "Amounts hidden" },
        ],
      },
    },
  },
  initialGlobals: { theme: "system", amounts: "visible" },
  parameters: {
    layout: "fullscreen",
    backgrounds: { disable: true },
    viewport: {
      options: {
        compact: {
          name: "Small phone",
          styles: { width: "320px", height: "640px" },
          type: "mobile",
        },
        phone: { name: "Phone", styles: { width: "390px", height: "844px" }, type: "mobile" },
        tablet: { name: "Tablet", styles: { width: "768px", height: "1024px" }, type: "tablet" },
        desktop: { name: "Desktop", styles: { width: "1440px", height: "900px" }, type: "desktop" },
      },
    },
  },
  decorators: [
    (Story, { id, title, args, globals }) => (
      <Sandbox key={`${id}:${args.scenario}`} theme={globals.theme} amounts={globals.amounts}>
        {title.startsWith("Components/") ? (
          <div style={{ padding: "var(--space-4)" }}>
            <Story />
          </div>
        ) : (
          <Story />
        )}
      </Sandbox>
    ),
  ],
} satisfies Preview;
