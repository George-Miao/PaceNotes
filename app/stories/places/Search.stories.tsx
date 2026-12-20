import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { PlaceSearch } from "~/components/places/Search";
import { kyoto, places } from "./fixtures";

function Preview({ scenario }: { scenario: string }) {
  const [time, setTime] = useState("12:30");
  const [checkIn, setCheckIn] = useState("2026-11-08");
  const [checkOut, setCheckOut] = useState("2026-11-10");
  const [added, setAdded] = useState("");
  const reservation = scenario === "Reservation";
  const lodging = scenario === "Lodging";
  return (
    <div style={{ maxWidth: "32rem" }}>
      <PlaceSearch
        title={lodging ? "Add lodging" : reservation ? "Add reservation" : "Add a place"}
        bias={kyoto}
        {...(reservation && {
          schedule: {
            type: "reservation",
            date: checkIn,
            startTime: time,
            onStartTimeChange: setTime,
          },
        })}
        {...(lodging && {
          schedule: {
            type: "lodging",
            checkInDate: checkIn,
            checkOutDate: checkOut,
            onCheckInDateChange: setCheckIn,
            onCheckOutDateChange: setCheckOut,
          },
        })}
        onAdd={async ({ reference }) => {
          if (scenario === "Error") throw new Error("Cannot add place");
          const name = places.get(reference.placeId)?.displayName;
          const when = lodging ? [checkIn, checkOut] : reservation ? [checkIn, time] : [];
          setAdded([name, ...when].join(" · "));
        }}
      />
      {added && <output>{added}</output>}
    </div>
  );
}

export default {
  title: "Components/Places/Place search",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Reservation", "Lodging", "Error"],
    },
  },
  render: Preview,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Place search" };
