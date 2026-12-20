import type { Meta } from "@storybook/react-vite";
import {
  PageNotFound,
  TripLoadError,
  TripLoading,
  TripNotFound,
} from "~/features/trip/route-state";

export default {
  title: "Views/Route status",
  args: { scenario: "Page not found" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Page not found", "Trip not found", "Loading", "Error"],
    },
  },
  render: ({ scenario }) => {
    switch (scenario) {
      case "Trip not found":
        return <TripNotFound />;
      case "Loading":
        return <TripLoading />;
      case "Error":
        return <TripLoadError />;
      default:
        return <PageNotFound />;
    }
  },
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Route status" };
