import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { MapDownloadDialog } from "~/components/places/MapDownload";

function Preview({ scenario }: { scenario: string }) {
  const [open, setOpen] = useState(true);
  const [saved, setSaved] = useState(scenario === "Saved");
  return open ? (
    <MapDownloadDialog
      saved={saved}
      busy={scenario === "Downloading"}
      progress={scenario === "Downloading" ? { done: 24, total: 72 } : null}
      failure={scenario === "Error" ? "mapAccessDenied" : null}
      onDownload={() => setSaved(true)}
      onRemove={() => setSaved(false)}
      onClose={() => setOpen(false)}
    />
  ) : (
    <button type="button" className="secondary-button" onClick={() => setOpen(true)}>
      Offline map
    </button>
  );
}

export default {
  title: "Components/Places/Offline map download",
  args: { scenario: "Available" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Available", "Downloading", "Saved", "Error"],
    },
  },
  render: ({ scenario }) => <Preview key={scenario} scenario={scenario} />,
} satisfies Meta<{ scenario: string }>;

export const Download = {};
export const Saved = { args: { scenario: "Saved" } };
export const Downloading = { args: { scenario: "Downloading" } };
export const ErrorState = { args: { scenario: "Error" } };
