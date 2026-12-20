import type { Meta } from "@storybook/react-vite";
import { useRef, useState } from "react";
import { PlaceDetails } from "~/components/places/Details";
import DetailsDrawer from "~/components/places/DetailsDrawer";
import { DrawerGrip } from "~/components/places/DrawerGrip";
import styles from "~/components/places/MapPlaceDetails.module.css";
import { garden } from "./fixtures";

function Preview({ scenario }: { scenario: string }) {
  const [open, setOpen] = useState(true);
  const [mounted, setMounted] = useState(true);
  const close = useRef<HTMLButtonElement>(null);
  const id = scenario === "Error" ? "retry" : scenario === "Loading" ? "loading" : garden.placeId;
  return mounted ? (
    <DetailsDrawer
      ref={null}
      label="Place details"
      open={open}
      setOpen={setOpen}
      onClose={() => setMounted(false)}
      initialFocus={close}
      gohanPanel={undefined}
    >
      <div className={styles.header}>
        <DrawerGrip dismiss={() => setOpen(false)} />
        <button ref={close} type="button" className="text-button" onClick={() => setOpen(false)}>
          Close
        </button>
      </div>
      <div className={styles.content}>
        <PlaceDetails placeId={id} />
      </div>
    </DetailsDrawer>
  ) : (
    <button
      type="button"
      className="secondary-button"
      onClick={() => {
        setOpen(true);
        setMounted(true);
      }}
    >
      {garden.displayName}
    </button>
  );
}

export default {
  title: "Components/Places/Details drawer",
  args: { scenario: "Populated" },
  argTypes: { scenario: { control: "select", options: ["Populated", "Loading", "Error"] } },
  render: Preview,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Details drawer" };
