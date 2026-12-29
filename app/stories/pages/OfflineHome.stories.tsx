import type { Meta, StoryObj } from "@storybook/react-vite";
import { OfflineHome } from "~/components/pages/OfflineHome";

const meta = {
  title: "Views/Offline trips",
  component: OfflineHome,
  args: {
    missing: false,
    trips: [
      {
        id: "example-offline-lake-trip",
        title: "Lake Kawaguchi",
        startDate: "2027-04-12",
        endDate: "2027-04-16",
      },
      {
        id: "example-offline-city-trip",
        title: "",
        startDate: "2027-04-11",
        endDate: "2027-04-11",
      },
    ],
  },
} satisfies Meta<typeof OfflineHome>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Saved: Story = {};
export const Empty: Story = { args: { trips: [] } };
export const MissingTrip: Story = { args: { missing: true } };
