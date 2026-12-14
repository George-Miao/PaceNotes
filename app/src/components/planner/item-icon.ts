import bedDoubleIcon from "@iconify-icons/lucide/bed-double";
import busIcon from "@iconify-icons/lucide/bus";
import calendarCheckIcon from "@iconify-icons/lucide/calendar-check-2";
import carFrontIcon from "@iconify-icons/lucide/car-front";
import clockIcon from "@iconify-icons/lucide/clock-3";
import footprintsIcon from "@iconify-icons/lucide/footprints";
import mapPinIcon from "@iconify-icons/lucide/map-pin";
import planeIcon from "@iconify-icons/lucide/plane";
import routeIcon from "@iconify-icons/lucide/route";
import shipIcon from "@iconify-icons/lucide/ship";
import stickyNoteIcon from "@iconify-icons/lucide/sticky-note";
import trainFrontIcon from "@iconify-icons/lucide/train-front";
import type { ItineraryItem, TransportMode, TravelMode } from "~/features/trip/model";

export function iconForItem(item: ItineraryItem) {
  if (item.type === "note") return stickyNoteIcon;
  if (item.type === "lodging") return bedDoubleIcon;
  if (item.type === "reservation") return calendarCheckIcon;
  if (item.type === "transport") return iconForTransportMode(item.transport?.mode ?? "train");
  return item.place ? mapPinIcon : clockIcon;
}

export function iconForTransportMode(mode: TransportMode) {
  switch (mode) {
    case "plane":
      return planeIcon;
    case "bus":
      return busIcon;
    case "ferry":
      return shipIcon;
    case "custom":
      return routeIcon;
    default:
      return trainFrontIcon;
  }
}

export function iconForTravelMode(mode: TravelMode) {
  if (mode === "WALKING") return footprintsIcon;
  if (mode === "TRANSIT") return trainFrontIcon;
  return carFrontIcon;
}
