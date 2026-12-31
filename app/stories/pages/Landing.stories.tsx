import type { Meta } from "@storybook/react-vite";
import { useRouterState } from "@tanstack/react-router";
import { useLayoutEffect } from "react";
import { LandingPage } from "~/components/pages/LandingPage";
import { openLanding } from "./actions";

function Landing({ scenario }: { scenario: string }) {
  useLayoutEffect(() => openLanding(scenario), [scenario]);
  const path = useRouterState({ select: (state) => state.location.pathname });
  const access =
    scenario === "Signed out"
      ? "anonymous"
      : scenario === "Link only"
        ? "unconfigured"
        : "signed-in";
  return <LandingPage key={`${path}:${scenario}`} access={access} />;
}

export default {
  title: "Views/Landing",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      description:
        "Select a destination and submit to try creation states, or delete a recent trip.",
      options: [
        "Populated",
        "Combined history",
        "Signed out",
        "Link only",
        "Empty",
        "Loading",
        "Error",
        "Creating",
        "Creation limit",
        "Creation error",
        "Deletion error",
      ],
    },
  },
  render: ({ scenario }) => <Landing scenario={scenario} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Landing" };
export const CombinedHistory = { args: { scenario: "Combined history" } };
export const EmptyHistory = { args: { scenario: "Empty" } };
export const LoadingHistory = { args: { scenario: "Loading" } };
export const MobileHistory = {
  args: { scenario: "Combined history" },
  globals: { viewport: { value: "mobile1", isRotated: false } },
};
