import { Doc } from "yjs";
import { initializeTripDocument } from "~/features/collaboration/document";
import { placement, type TripChoice } from "~/features/trip/alternatives";
import {
  createInitialSnapshot,
  itemForCreate,
  lodgingForDates,
  type TripSnapshot,
} from "~/features/trip/model";
import { addDateDays } from "~/features/trip/temporal";
import { quote } from "../expenses/payment";

export const tripId = "storybook-kyoto-weekend";
export const arrival = "2027-04-09";
export const saturday = "2027-04-10";
export const departure = "2027-04-11";
export const title = "Kyoto in blossom";
export const editorId = "a6cb7315-7774-495e-9b02-219334894263";
const friendId = "58402638-c7aa-4619-ba6c-ecff04cdd25e";
export const choiceId = "morning";

export const train = itemForCreate("transport", arrival, {
  id: "train",
  title: "Hikari 503 · Tokyo to Kyoto",
  startTime: "07:03",
  durationMinutes: 159,
  details: "Car 8, seats 6D and 6E. **Mount Fuji** is on the right.",
  transport: { mode: "train", customMode: "", from: null, to: { placeId: "station" } },
});
export const note = itemForCreate("note", arrival, {
  id: "lockers",
  title: "Leave bags at the station",
  details: "Use the lockers by the **central exit**.\n\n- Keep the key\n- Collect before dinner",
});
export const garden = itemForCreate("place", arrival, {
  id: "garden",
  title: "Morning in the gardens",
  startTime: "10:30",
  durationMinutes: 90,
  place: { placeId: "garden" },
  travelMode: "TRANSIT",
  details: "Take the path along the pond to see the weeping cherries.",
});
export const lunch = itemForCreate("reservation", arrival, {
  id: "lunch",
  title: "Soba tasting for two",
  startTime: "12:45",
  durationMinutes: 60,
  place: { placeId: "soba" },
  travelMode: "WALKING",
  details: "Ask for the seats facing the courtyard.",
  reservation: { provider: "Table booking", confirmation: "KY-409" },
});
export const stay = itemForCreate("lodging", arrival, {
  id: "stay",
  title: "Riverside ryokan",
  durationMinutes: 0,
  place: { placeId: "inn" },
  travelMode: "TRANSIT",
  lodging: lodgingForDates(arrival, departure, { [departure]: "09:30" }),
  details: "Check in after 15:00. Breakfast is served from 07:00.",
});
const river = itemForCreate("place", saturday, {
  id: "river",
  title: "Walk across Willow Bridge",
  startTime: "09:15",
  durationMinutes: 75,
  place: { placeId: "bridge" },
  travelMode: "TRANSIT",
});
const tea = itemForCreate("place", saturday, {
  id: "tea",
  title: "Tea ceremony",
  startTime: "09:30",
  durationMinutes: 60,
  place: { placeId: "tea" },
  travelMode: "WALKING",
});
const bakery = itemForCreate("place", saturday, {
  id: "bakery",
  title: "Pick up melon pan",
  startTime: "11:30",
  durationMinutes: 30,
  place: { placeId: "bakery" },
  travelMode: "WALKING",
});
export const reminder = itemForCreate("note", saturday, {
  id: "reminder",
  title: "Check the return train",
  details: "Reserve seats together before the afternoon rush.",
});
const leave = itemForCreate("transport", departure, {
  id: "departure",
  title: "Kyoto to Osaka",
  startTime: "11:00",
  durationMinutes: 30,
  transport: { mode: "train", customMode: "", from: { placeId: "station" }, to: null },
});
const inbox = itemForCreate("place", null, {
  id: "inbox",
  title: "Evening stroll by the river",
  place: { placeId: "bridge" },
  details: "Save for a clear evening.",
});

function morning(scenario: string): TripChoice {
  const multiDay = scenario === "Multiple days";
  const dayId = multiDay ? departure : saturday;
  return {
    id: choiceId,
    name: multiDay ? "Weekend mornings" : "Saturday morning",
    dayId: saturday,
    selectedId: scenario === "Rain route" ? "rain" : "sun",
    parentOptionId: null,
    options: [
      {
        id: "sun",
        name: "Riverside walk",
        note:
          scenario === "Single day" || multiDay
            ? ""
            : "Go early to beat the crowds. Bring a camera.",
        placements: [placement(river, 5), placement(bakery, 7)],
      },
      {
        id: "rain",
        name: "Tea and pastries",
        note: "An indoor route if it rains. **Arrive 10 minutes early.**",
        placements: [
          placement({ ...tea, dayId }, 6),
          placement({ ...bakery, dayId, startTime: "11:00" }, 7),
        ],
      },
    ],
  };
}

export function itinerary(scenario: string): TripSnapshot {
  const kyoto = { title, destination: { placeId: "kyoto" }, timeZone: "Asia/Tokyo" };
  if (scenario === "In progress") {
    const today = new Intl.DateTimeFormat("sv-SE", { timeZone: kyoto.timeZone }).format(new Date());
    return createInitialSnapshot(tripId, {
      ...kyoto,
      startDate: addDateDays(today, -10),
      endDate: addDateDays(today, 3),
    });
  }
  const trip = createInitialSnapshot(tripId, {
    ...kyoto,
    startDate: arrival,
    endDate: scenario === "Long trip" ? "2027-05-08" : scenario === "One day" ? arrival : departure,
  });
  trip.defaultTravelMode = "TRANSIT";
  trip.currency = "JPY";
  if (scenario === "Empty" || scenario === "One day") return trip;
  trip.friends = {
    [editorId]: { id: editorId, name: "Rin Sato", color: "#2263a6", archived: false },
    [friendId]: { id: friendId, name: "Leo Bell", color: "#a34e25", archived: false },
  };
  const expenseId = "872e4d36-e319-475a-9150-c0d2d2b41a54";
  trip.expenses[expenseId] = {
    id: expenseId,
    description: "Lunch for two",
    category: "food",
    amountMinor: 4200,
    currency: "JPY",
    payerId: editorId,
    split: { kind: "equal", friendIds: [editorId, friendId] },
    itemId: lunch.id,
    date: arrival,
    followsItemDate: true,
    conversion: quote(4200, "JPY", "JPY", arrival),
  };
  trip.media = {
    [train.id]: {
      image: null,
      attachments: [{ id: "791a9cf4-32ad-42b2-98cc-0a0c299e0942", name: "Meeting point.txt" }],
    },
  };
  const entries = [
    scenario === "Shared pins"
      ? itemForCreate("transport", arrival, {
          id: train.id,
          title: "Bus to the gardens",
          startTime: "10:00",
          durationMinutes: 25,
          transport: {
            mode: "bus",
            customMode: "",
            from: { placeId: "station" },
            to: { placeId: "garden" },
          },
        })
      : train,
    note,
    garden,
    scenario === "Overlap" ? { ...lunch, startTime: "11:15" } : lunch,
    stay,
    river,
    tea,
    bakery,
    reminder,
    leave,
    inbox,
  ];
  if (scenario === "Long trip") {
    for (const { id: dayId } of trip.days.slice(3)) {
      for (const item of [garden, lunch, note]) {
        entries.push({ ...item, id: `${dayId}-${item.id}`, dayId });
      }
    }
  }
  trip.order = entries.map((item) => item.id);
  trip.items = Object.fromEntries(entries.map((item) => [item.id, item]));
  trip.choices = [morning(scenario)];
  if (scenario === "Missing lodging") {
    delete trip.items[stay.id];
    trip.order = trip.order.filter((id) => id !== stay.id);
  }
  return trip;
}

export function createDocument(scenario: string) {
  const document = new Doc();
  initializeTripDocument(document, itinerary(scenario));
  return document;
}
