import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { LandingPage } from "~/components/pages/LandingPage";
import { TripLoading, UpdateNotice } from "~/features/trip/route-state";

function Preview({ scenario }: { scenario: string }) {
  const [status, setStatus] = useState<"available" | "dismissed" | "installed">("available");
  return (
    <>
      {scenario === "Landing" ? (
        <LandingPage key={String(status === "installed")} access="anonymous" />
      ) : (
        <TripLoading />
      )}
      {status === "available" && (
        <UpdateNotice
          onDismiss={() => setStatus("dismissed")}
          onReload={() => setStatus("installed")}
        />
      )}
    </>
  );
}

export default {
  title: "Components/App shell/Update notice",
  args: { scenario: "Landing" },
  argTypes: { scenario: { control: "select", options: ["Landing", "Loading"] } },
  render: ({ scenario }) => <Preview scenario={scenario} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Update notice" };
