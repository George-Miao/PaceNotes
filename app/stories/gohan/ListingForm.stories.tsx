import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { type ListingDraft, ListingForm } from "~/components/gohan/ListingForm";
import { ListingSkeleton } from "~/components/gohan/Loading";
import styles from "~/components/gohan/Panel.module.css";
import type { RestaurantDetail } from "~/features/gohan/model";
import { garden } from "../places/fixtures";
import { member } from "./actions";
import { GohanStory } from "./fixtures";

const venue = {
  name: garden.displayName,
  address: garden.address,
  genre: "",
  lat: garden.latitude,
  lng: garden.longitude,
};

function Preview({ scenario }: { scenario: string }) {
  const [listed, setListed] = useState<RestaurantDetail | null>(null);
  const [draft, setDraft] = useState<ListingDraft | null>(
    scenario === "Draft"
      ? {
          venue,
          listing: {
            placeId: garden.placeId,
            lat: venue.lat,
            lng: venue.lng,
            name: "Lantern Garden Café",
            genre: "Café",
          },
        }
      : null,
  );
  return (
    <div className={styles.panel} style={{ maxWidth: "32rem" }}>
      <GohanStory scenario={scenario}>
        {(gohan) =>
          listed ? (
            <output>{listed.name} · Listed</output>
          ) : gohan.loading ? (
            <ListingSkeleton />
          ) : (
            <ListingForm
              placeId={scenario === "Error" ? "unknown" : garden.placeId}
              countryHint="JP"
              user={member}
              draft={draft}
              onDraft={setDraft}
              onFailure={gohan.fail}
              onListed={({ restaurant }) => setListed(restaurant)}
            />
          )
        }
      </GohanStory>
    </div>
  );
}

export default {
  title: "Components/Gohan/Gohan listing form",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Draft", "Loading", "Error"],
    },
  },
  render: Preview,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Gohan listing form" };
