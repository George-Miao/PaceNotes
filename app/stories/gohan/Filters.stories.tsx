import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { Filters } from "~/components/gohan/Filters";
import { VerdictBadge } from "~/components/gohan/Verdict";
import { filterRestaurants, type RestaurantFilter } from "~/features/gohan/model";
import { catalog } from "./actions";
import { GohanStory } from "./fixtures";

function Preview({ scenario }: { scenario: string }) {
  const [filters, setFilters] = useState<RestaurantFilter>(
    scenario === "Wishlist"
      ? { wanted: true }
      : scenario === "No results"
        ? { query: "ramen" }
        : {},
  );
  const results = filterRestaurants(catalog.places, filters);
  return (
    <GohanStory scenario={scenario}>
      {() => (
        <div style={{ maxWidth: "24rem" }}>
          <Filters filters={filters} onChange={setFilters} />
          <output>{results.length} matches</output>
          {results.map((restaurant) => (
            <p key={restaurant.id}>
              {restaurant.name} <VerdictBadge verdict={restaurant.verdict} />
            </p>
          ))}
        </div>
      )}
    </GohanStory>
  );
}

export default {
  title: "Components/Gohan/Gohan filters",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Wishlist", "No results", "Visitor"],
    },
  },
  render: Preview,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Gohan filters" };
