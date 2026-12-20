import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { ConsentPage } from "~/features/auth/GrantPages";
import { application, desktop } from "./fixtures";
import { GrantPreview } from "./GrantPreview";
import { Keys } from "./Keys";

function Consent({ scenario }: { scenario: string }) {
  const [allowed, setAllowed] = useState<boolean>();
  const gohan = scenario === "Gohan access";
  const client =
    scenario === "Long name"
      ? "Itinerary calendar and rail connection alerts for extended family travel across Japan"
      : application.name;
  if (allowed !== undefined) {
    return (
      <Keys
        scenario="Populated"
        gohan={gohan}
        initial={allowed ? [{ ...application, name: client }, desktop] : [desktop]}
      />
    );
  }
  return (
    <GrantPreview
      onSubmit={(_, button) => {
        if (button instanceof HTMLButtonElement) setAllowed(button.value === "allow");
      }}
    >
      <ConsentPage
        path="/oauth/authorize"
        client={client}
        callback={new URL(application.redirect_uri)}
        gohan={gohan}
      />
    </GrantPreview>
  );
}

export default {
  title: "Views/Consent",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      description: "Allow or deny access to see the resulting list of connected applications.",
      options: ["Populated", "Gohan access", "Long name"],
    },
  },
  render: ({ scenario }) => <Consent scenario={scenario} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Consent" };
