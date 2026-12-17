export type Venue = { name: string; address: string; genre: string; lat: number; lng: number };

// Places has no original-name field. Use the region's likely language and script.
function localLanguage(country: string | null | undefined) {
  if (!country || !/^[a-z]{2}$/i.test(country)) return null;
  const { language, script } = new Intl.Locale(`und-${country}`).maximize();
  if (language === "zh") return script === "Hant" ? "zh-TW" : "zh-CN";
  return language;
}

const diningTypes = new Set([
  "bakery",
  "bar",
  "bar_and_grill",
  "beer_garden",
  "bistro",
  "brewery",
  "brewpub",
  "cafe",
  "cafeteria",
  "coffee_roastery",
  "coffee_shop",
  "coffee_stand",
  "confectionery",
  "deli",
  "diner",
  "gastropub",
  "hot_dog_stand",
  "ice_cream_shop",
  "noodle_shop",
  "pub",
  "steak_house",
  "tea_house",
  "winery",
]);

function isDiningPlace({ primaryType: type, types }: google.maps.places.Place) {
  if (!type) return false;
  return (
    diningTypes.has(type) ||
    /_(restaurant|bar|cafe|pub)$/.test(type) ||
    (type.endsWith("_shop") && types?.includes("food"))
  );
}

const localizedFields = ["displayName", "formattedAddress", "primaryTypeDisplayName"];

export async function loadVenue(
  Place: typeof google.maps.places.Place,
  id: string,
  countryHint: string | null,
): Promise<Venue | null> {
  const requestedLanguage = localLanguage(countryHint) ?? "en";
  const place = new Place({ id, requestedLanguage });
  await place.fetchFields({
    fields: ["location", "addressComponents", "primaryType", "types", ...localizedFields],
  });
  if (!place.location) return null;
  const lat = place.location.lat();
  const lng = place.location.lng();
  const country = place.addressComponents?.find((part) =>
    part.types.includes("country"),
  )?.shortText;
  const language = localLanguage(country);
  // A map click can be outside the trip destination, even in another country.
  let local = place;
  if (language && language !== requestedLanguage) {
    local = new Place({ id, requestedLanguage: language });
    await local.fetchFields({ fields: localizedFields });
  }
  const category = local.primaryTypeDisplayName ?? place.primaryTypeDisplayName;
  return {
    name: local.displayName ?? place.displayName ?? "",
    address: local.formattedAddress ?? place.formattedAddress ?? `${lat}, ${lng}`,
    genre: category && category.length <= 60 && isDiningPlace(place) ? category : "",
    lat,
    lng,
  };
}
