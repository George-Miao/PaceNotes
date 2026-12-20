import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { flushSync } from "react-dom";
import { GohanPage, gohanFailure } from "~/features/auth/GohanPage";
import type { GohanAccount, GohanPreview } from "~/features/gohan/connection.server";
import { useTripText } from "~/features/trip/language";
import { connected, grants } from "./fixtures";
import { GrantPreview } from "./GrantPreview";

function confirmation(account: GohanAccount | null, scenario: string): GohanPreview {
  return {
    id: "fe25fa24-03b9-40fd-9bd3-d55ba720a212",
    user: account?.user.id === connected.user.id ? { id: 417, name: "Kei Sato" } : connected.user,
    previous: account?.user.name ?? null,
    grants: scenario === "No active grants" ? [] : grants,
  };
}

function initialAccount(scenario: string): GohanAccount | null {
  switch (scenario) {
    case "Expired token":
      return { ...connected, error: "connect" };
    case "Populated":
    case "Replace connection":
      return connected;
    default:
      return null;
  }
}

function Gohan({ scenario }: { scenario: string }) {
  const text = useTripText();
  const [account, setAccount] = useState(() => initialAccount(scenario));
  const [preview, setPreview] = useState(() =>
    ["Confirmation", "No active grants", "Replace connection"].includes(scenario)
      ? confirmation(account, scenario)
      : null,
  );
  const [error, setError] = useState(
    scenario === "Error" ? gohanFailure("unavailable", text) : null,
  );

  function submit(form: HTMLFormElement) {
    if (scenario === "Loading") return;
    const action = form.elements.namedItem("action");
    if (!(action instanceof HTMLInputElement)) return;
    flushSync(() => {
      setError(null);
      switch (action.value) {
        case "verify":
          // Only exercise the confirmation flow; never read, store or submit a token.
          form.reset();
          setPreview(confirmation(account, scenario));
          break;
        case "connect":
          if (preview) setAccount({ id: preview.id, user: preview.user, error: null });
          setPreview(null);
          break;
        case "cancel":
          setPreview(null);
          break;
        case "disconnect":
          setAccount(null);
          break;
      }
    });
    document.getElementById("gohan-results")?.focus();
  }

  return (
    <GrantPreview account onSubmit={submit}>
      <GohanPage
        origin="https://gohan.example.org"
        state={preview ?? account}
        disabled={scenario === "Loading"}
        error={error}
      />
    </GrantPreview>
  );
}

export default {
  title: "Views/Gohan account",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      description: "Use any sample text in the token field. The preview works entirely offline.",
      options: [
        "Populated",
        "Disconnected",
        "Confirmation",
        "No active grants",
        "Replace connection",
        "Expired token",
        "Loading",
        "Error",
      ],
    },
  },
  render: ({ scenario }) => <Gohan scenario={scenario} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Gohan account" };
