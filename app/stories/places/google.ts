import type { GooglePlaceSelection, GooglePlaceView } from "~/features/google/google";
import type { TripLanguage } from "~/features/trip/model";
import { garden, places } from "./fixtures";

export { loadMapsLibrary, loadMarkerLibrary } from "./map";
export { loadRoutesLibrary } from "./routes";

// Local place data has no language-bound SDK session to reload.
export function googleLibraryLanguage(): TripLanguage | undefined {
  return undefined;
}

function lookup(id: string) {
  const view = places.get(id);
  if (!view) throw new RangeError("Place unavailable");
  return view;
}

export async function resolveGooglePlace(id: string): Promise<GooglePlaceView> {
  return lookup(id);
}

export function resolvePlannerPlaces(ids: string[]) {
  return ids.map(resolveGooglePlace);
}

export async function readGooglePlaceSelection({ id }: Place): Promise<GooglePlaceSelection> {
  const { latitude, longitude } = lookup(id);
  return { reference: { placeId: id }, location: { latitude, longitude } };
}

class Place {
  readonly id: string;
  constructor({ id }: { id: string }) {
    this.id = id;
  }

  async fetchFields() {
    const view = lookup(this.id);
    Object.assign(this, view, {
      location: { lat: () => view.latitude, lng: () => view.longitude },
      addressComponents: [{ types: ["country"], shortText: view.countryCode }],
      formattedAddress: view.address,
      primaryTypeDisplayName: view.primaryType.replaceAll("_", " "),
    });
    return { place: this };
  }
}

// Implement only the provider elements' public events. The host, form, errors,
// tabs, focus and selection handling all belong to PaceNotes.
class PlaceAutocompleteElement extends HTMLElement {
  includedPrimaryTypes?: string[];
  private input = document.createElement("input");

  connectedCallback() {
    const list = document.createElement("datalist");
    list.id = crypto.randomUUID();
    const choices = [...places.values()].filter(
      ({ primaryType }) =>
        !this.includedPrimaryTypes || this.includedPrimaryTypes.includes(primaryType),
    );
    for (const { displayName, address } of choices) list.append(new Option(address, displayName));
    const input = this.input;
    input.type = "search";
    input.className = "field-control";
    input.setAttribute("aria-label", this.getAttribute("aria-label") ?? "Place");
    input.setAttribute("list", list.id);
    input.placeholder = choices
      .map(({ displayName }) => displayName)
      .slice(0, 2)
      .join(", ");
    const select = (partial: boolean) => {
      const query = input.value.trim().toLowerCase();
      if (!query) return;
      const choice = choices.find(({ displayName }) =>
        partial ? displayName.toLowerCase().includes(query) : displayName.toLowerCase() === query,
      );
      if (!choice) return;
      input.value = choice.displayName;
      const id = this.closest("[data-selection-error]") ? "unavailable" : choice.placeId;
      this.dispatchEvent(
        Object.assign(new Event("gmp-select"), {
          placePrediction: { toPlace: () => new Place({ id }) },
        }),
      );
    };
    input.oninput = (event) => {
      if (!(event instanceof InputEvent) || event.inputType !== "insertText") select(false);
    };
    input.onkeydown = (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      select(true);
    };
    this.replaceChildren(input, list);
  }

  override focus(options?: FocusOptions) {
    this.input.focus(options);
  }
}

class PlaceDetailsElement extends HTMLElement {
  connectedCallback() {
    const request = this.querySelector("gmp-place-details-place-request");
    const id = request?.place?.id;
    if (id === "loading") return;
    const host = this.closest<HTMLElement>('[role="dialog"], [data-place-preview]');
    if (id === "retry" && host && !host.dataset.retried) {
      host.dataset.retried = "true";
      this.dispatchEvent(new Event("gmp-error"));
      return;
    }
    const view = id === "retry" ? garden : id && places.get(id);
    if (!view) {
      this.dispatchEvent(new Event("gmp-error"));
      return;
    }
    const article = document.createElement("article");
    article.style.padding = "var(--space-4)";
    const heading = document.createElement("h3");
    heading.textContent = view.displayName;
    const address = document.createElement("p");
    address.textContent = `${view.primaryType.replaceAll("_", " ")} · ${view.address}`;
    article.append(heading, address);
    const photo = view.photos[0];
    if (photo) {
      const image = new Image();
      image.alt = "";
      image.src = photo.url;
      image.style.width = "100%";
      image.style.maxHeight = "15rem";
      image.style.objectFit = "cover";
      article.append(image);
    }
    this.replaceChildren(article);
    this.dispatchEvent(new Event("gmp-load"));
  }
}

export async function loadPlacesLibrary() {
  if (!customElements.get("offline-place-picker")) {
    customElements.define("offline-place-picker", PlaceAutocompleteElement);
    customElements.define("offline-place-details", PlaceDetailsElement);
  }
  return {
    Place,
    PlaceAutocompleteElement: customElements.get("offline-place-picker"),
    PlaceDetailsElement: customElements.get("offline-place-details"),
  };
}
