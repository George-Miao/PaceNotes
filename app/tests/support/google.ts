import type { Page } from "@playwright/test";

export async function mockGoogle(page: Page, cluster = false) {
  await page.route("https://*.open-meteo.com/**", (route) => route.fulfill({ status: 503 }));
  await page.addInitScript((cluster) => {
    class MockPlaceAutocompleteElement extends HTMLElement {
      locationBias: unknown;
      private language = "";
      get requestedLanguage() {
        return this.language;
      }
      set requestedLanguage(value: string) {
        this.language = value;
        const scope = globalThis as typeof globalThis & {
          __pacenotesAutocompleteLanguages?: string[];
        };
        scope.__pacenotesAutocompleteLanguages?.push(value);
      }
    }
    if (!customElements.get("gmp-place-autocomplete")) {
      customElements.define("gmp-place-autocomplete", MockPlaceAutocompleteElement);
    }
    const mockPlaceLocations = new Map([
      ["placement-portland", { latitude: 1, longitude: 0 }],
      ["placement-ellsworth", { latitude: 2, longitude: 0 }],
      ["cafe-anchor", { latitude: 35, longitude: 139 }],
      ["cafe", { latitude: 35.001, longitude: 139 }],
      ["museum-anchor", { latitude: 36, longitude: 140 }],
      ["museum", { latitude: 36.001, longitude: 140 }],
      ["ramen-shop", { latitude: 38, longitude: 142 }],
      ["no-detail-start", { latitude: 37, longitude: 141 }],
      ["no-detail-end", { latitude: 37.1, longitude: 141.1 }],
    ]);
    class MockPlace {
      id: string;
      get photos() {
        if (this.id !== "photo-stop") return [];
        return ["Garden", "Bridge"].map((name) => ({
          authorAttributions: [{ displayName: name, uri: `https://example.com/${name}` }],
          getURI: ({ maxWidth }: { maxWidth: number }) =>
            `/icon.svg?view=${name}&width=${maxWidth}`,
        }));
      }
      displayName: string;
      addressComponents?: { types: string[]; shortText: string }[];
      primaryType?: string;
      primaryTypeDisplayName?: string;
      location: { lat: () => number; lng: () => number };
      private language: string;
      get requestedLanguage() {
        return this.language;
      }
      constructor({ id, requestedLanguage }: { id: string; requestedLanguage?: string }) {
        this.language = requestedLanguage ?? "";
        this.id = id;
        const scope = globalThis as typeof globalThis & {
          __pacenotesPlaceLanguages?: string[];
        };
        scope.__pacenotesPlaceLanguages?.push(requestedLanguage ?? "");
        this.displayName =
          requestedLanguage === "zh-CN"
            ? `简体-${id}`
            : requestedLanguage === "zh-TW"
              ? `繁體-${id}`
              : "Test destination";
        const location = mockPlaceLocations.get(id) ?? { latitude: 35.6762, longitude: 0 };
        this.location = { lat: () => location.latitude, lng: () => location.longitude };
      }
      async fetchFields({ fields }: { fields: string[] }): Promise<void> {
        if (this.id === "ramen-shop") {
          if (fields.includes("addressComponents")) {
            this.addressComponents = [{ types: ["country"], shortText: "JP" }];
          }
          if (fields.includes("primaryType")) this.primaryType = "ramen_restaurant";
          if (fields.includes("displayName") && this.language === "ja")
            this.displayName = "麺処 山川";
          if (fields.includes("primaryTypeDisplayName")) {
            this.primaryTypeDisplayName =
              this.language === "ja" ? "ラーメン屋" : "Ramen restaurant";
          }
        } else if (this.id === "museum" && fields.includes("primaryTypeDisplayName")) {
          this.addressComponents = [{ types: ["country"], shortText: "TW" }];
          this.primaryType = "museum";
          this.primaryTypeDisplayName = "Museum";
          this.displayName = this.language === "zh-TW" ? "市立博物館" : "City Museum";
        }
        const scope = globalThis as typeof globalThis & { __pacenotesPlaceLookups?: string[] };
        scope.__pacenotesPlaceLookups ??= [];
        scope.__pacenotesPlaceLookups.push(this.id);
      }
    }
    class MockPlaceDetailsElement extends HTMLElement {
      connectedCallback() {
        const request = this.querySelector<
          HTMLElement & { place: { id: string; requestedLanguage: string } }
        >("gmp-place-details-place-request");
        const heading = document.createElement("h3");
        heading.textContent =
          request?.place.requestedLanguage === "zh-CN"
            ? `简体-${request.place.id}`
            : request?.place.id === "museum"
              ? "City Museum"
              : "Corner Cafe";
        this.append(heading);
        queueMicrotask(() => this.dispatchEvent(new Event("gmp-load")));
      }
    }
    if (!customElements.get("gmp-place-details")) {
      customElements.define("gmp-place-details", MockPlaceDetailsElement);
    }
    type MockMapEvent = { placeId: string; stop: () => void };
    type MockCenter = { lat: number; lng: number };
    class MockMap {
      readonly canvas = Object.assign(document.createElement("div"), {
        lines: new Set<MockPolyline>(),
      });
      listeners = new Map<string, Set<(event?: MockMapEvent) => void>>();
      center: MockCenter | undefined;
      zoom: number;
      frames: { center: MockCenter; zoom: number }[] = [];
      constructor(
        readonly host: HTMLElement,
        options: { center?: MockCenter; zoom?: number } = {},
      ) {
        const scope = globalThis as typeof globalThis & {
          __pacenotesMap?: MockMap;
          __pacenotesMapConstructions?: number;
        };
        this.center = options.center;
        this.zoom = options.zoom ?? 12;
        scope.__pacenotesMap = this;
        scope.__pacenotesMapConstructions = (scope.__pacenotesMapConstructions ?? 0) + 1;
        const canvas = this.canvas;
        for (const name of ["Museum", "Cafe"]) {
          const button = document.createElement("button");
          button.textContent = `Map location: ${name}`;
          button.addEventListener("click", () => {
            this.emit("click", { placeId: name.toLowerCase(), stop() {} });
          });
          canvas.append(button);
        }
        host.replaceChildren(canvas);
      }
      addListener(name: string, listener: (event?: MockMapEvent) => void) {
        let callbacks = this.listeners.get(name);
        if (!callbacks) {
          callbacks = new Set();
          this.listeners.set(name, callbacks);
        }
        callbacks.add(listener);
        return {
          remove: () => {
            callbacks.delete(listener);
            if (callbacks.size === 0) this.listeners.delete(name);
          },
        };
      }
      emit(name: string, event?: MockMapEvent) {
        for (const listener of this.listeners.get(name) ?? []) listener(event);
      }
      moveCamera(camera: { center: MockCenter; zoom: number }) {
        this.frames.push(camera);
        this.center = camera.center;
        this.zoom = camera.zoom;
        this.emit("idle");
      }
      setCenter(center: MockCenter): void {
        this.center = center;
      }
      getCenter() {
        const center = this.center;
        return center && { lat: () => center.lat, lng: () => center.lng };
      }
      getDiv() {
        return this.host;
      }
      getBounds() {
        return {
          contains: ({ lat, lng }: MockCenter) => Math.abs(lat) <= 90 && Math.abs(lng) <= 180,
        };
      }
      getZoom() {
        return this.zoom;
      }
      setZoom(zoom: number): void {
        this.zoom = zoom;
      }
      getMapCapabilities() {
        return { isAdvancedMarkersAvailable: true };
      }
      getProjection() {
        return cluster ? {} : null;
      }
    }
    type MockLineOptions = {
      strokeWeight?: number;
      strokeOpacity?: number;
      icons?: { icon?: { path?: unknown; strokeOpacity?: number; strokeWeight?: number } }[];
      path?: { lat: number; lng: number }[];
    };
    class MockPolyline {
      active = true;
      kind: "route" | "transport";
      dashed: boolean;
      readonly options: MockLineOptions & { map: MockMap };
      constructor(options: MockLineOptions & { map: MockMap }) {
        this.options = options;
        options.map.canvas.lines.add(this);
        this.kind = options.strokeOpacity === 0 ? "transport" : "route";
        this.dashed = (options.icons?.length ?? 0) > 0;
        const scope = globalThis as typeof globalThis & {
          __pacenotesRoutePolylines?: number;
          __pacenotesRoutePolylineConstructions?: number;
          __pacenotesTransportPolylines?: number;
          __pacenotesDashedTransportPolylines?: number;
          __pacenotesPolylineOptions?: Array<{
            dashPath: unknown;
            dashOpacity: number | undefined;
            path: unknown[];
            strokeOpacity: number | undefined;
          }>;
        };
        const key =
          this.kind === "route" ? "__pacenotesRoutePolylines" : "__pacenotesTransportPolylines";
        scope[key] = (scope[key] ?? 0) + 1;
        if (this.kind === "transport" && this.dashed) {
          scope.__pacenotesDashedTransportPolylines =
            (scope.__pacenotesDashedTransportPolylines ?? 0) + 1;
        }
        const dash = options.icons?.[0]?.icon;
        scope.__pacenotesPolylineOptions?.push({
          dashPath: dash?.path,
          dashOpacity: dash?.strokeOpacity,
          path: options.path ?? [],
          strokeOpacity: options.strokeOpacity,
        });
        if (this.kind === "route") {
          scope.__pacenotesRoutePolylineConstructions =
            (scope.__pacenotesRoutePolylineConstructions ?? 0) + 1;
        }
      }
      setOptions(options: MockLineOptions) {
        Object.assign(this.options, options);
      }
      setMap(map: unknown): void {
        if (map !== null || !this.active) return;
        this.options.map.canvas.lines.delete(this);
        this.active = false;
        const scope = globalThis as typeof globalThis & {
          __pacenotesRoutePolylines?: number;
          __pacenotesTransportPolylines?: number;
          __pacenotesDashedTransportPolylines?: number;
        };
        const key =
          this.kind === "route" ? "__pacenotesRoutePolylines" : "__pacenotesTransportPolylines";
        scope[key] = Math.max(0, (scope[key] ?? 0) - 1);
        if (this.kind === "transport" && this.dashed) {
          scope.__pacenotesDashedTransportPolylines = Math.max(
            0,
            (scope.__pacenotesDashedTransportPolylines ?? 0) - 1,
          );
        }
      }
    }
    class MockLatLng {
      constructor(
        private readonly latitude: number,
        private readonly longitude: number,
      ) {}
      lat() {
        return this.latitude;
      }
      lng() {
        return this.longitude;
      }
    }
    class MockLatLngBounds {
      north = -90;
      south = 90;
      east = -180;
      west = 180;
      extend(point: MockCenter | MockLatLng) {
        const lat = point instanceof MockLatLng ? point.lat() : point.lat;
        const lng = point instanceof MockLatLng ? point.lng() : point.lng;
        this.north = Math.max(this.north, lat);
        this.south = Math.min(this.south, lat);
        this.east = Math.max(this.east, lng);
        this.west = Math.min(this.west, lng);
        return this;
      }
      toJSON() {
        const { north, south, east, west } = this;
        return { north, south, east, west };
      }
    }
    class MockAdvancedMarkerElement {
      content: HTMLElement;
      mapValue: unknown;
      position: { lat: number; lng: number };
      constructor({
        map,
        position,
        content,
      }: {
        map: unknown;
        position: { lat: number; lng: number };
        content: HTMLElement;
      }) {
        const scope = globalThis as typeof globalThis & {
          __pacenotesMarkerConstructions?: number;
        };
        scope.__pacenotesMarkerConstructions = (scope.__pacenotesMarkerConstructions ?? 0) + 1;
        this.content = content;
        this.mapValue = null;
        this.position = position;
        this.map = map;
      }
      get map() {
        return this.mapValue;
      }
      set map(value: unknown) {
        this.mapValue = value;
        if (value instanceof MockMap) value.canvas.append(this.content);
        else this.content.remove();
      }
      addListener(name: string, listener: EventListener) {
        const event = name === "gmp-click" ? "click" : name;
        this.content.addEventListener(event, listener);
        return { remove: () => this.content.removeEventListener(event, listener) };
      }
    }
    class MockOverlayView {
      map: unknown = null;
      onAdd?: () => void;
      onRemove?: () => void;
      getMap() {
        return this.map;
      }
      getProjection() {
        if (!(this.map instanceof MockMap)) return null;
        const { clientWidth, clientHeight } = this.map.getDiv();
        return {
          // The fixture's bounds span the whole world.
          fromLatLngToContainerPixel: ({ lat, lng }: MockCenter) => ({
            x: ((lng + 180) / 360) * clientWidth,
            y: ((90 - lat) / 180) * clientHeight,
          }),
        };
      }
      setMap(map: unknown) {
        if (this.map && !map) this.onRemove?.();
        this.map = map;
        if (map) this.onAdd?.();
      }
    }
    for (const method of ["getMap", "getProjection", "setMap"]) {
      const descriptor = Object.getOwnPropertyDescriptor(MockOverlayView.prototype, method);
      if (!descriptor) throw new Error(`Missing mock OverlayView method: ${method}`);
      Object.defineProperty(MockOverlayView.prototype, method, { ...descriptor, enumerable: true });
    }
    type MockRouteLocation = {
      id?: string;
      lat?: number;
      lng?: number;
      location?: { lat: () => number; lng: () => number };
    };
    const routeCoordinates = (location: MockRouteLocation) => {
      if (location.location) {
        return { lat: location.location.lat(), lng: location.location.lng() };
      }
      if (location.lat === undefined || location.lng === undefined) {
        throw new Error("Route location has no coordinates");
      }
      return { lat: location.lat, lng: location.lng };
    };
    const routeDurationMillis = (origin: MockRouteLocation, destination: MockRouteLocation) => {
      const originCoordinates = routeCoordinates(origin);
      const destinationCoordinates = routeCoordinates(destination);
      const routeMinutes: Record<string, number> = {
        "3:1": 100,
        "1:3": 105,
        "3:2": 60,
        "1:2": 145,
      };
      return (
        (routeMinutes[`${originCoordinates.lat}:${destinationCoordinates.lat}`] ?? 10) * 60_000
      );
    };
    const MockRoute = {
      async computeRoutes({
        origin,
        destination,
        intermediates = [],
        language,
        departureTime,
        travelMode,
        routingPreference,
      }: {
        origin: MockRouteLocation;
        destination: MockRouteLocation;
        intermediates?: Array<{ location: MockRouteLocation }>;
        language?: string;
        departureTime?: Date;
        travelMode: string;
        routingPreference?: string;
      }) {
        const routeScope = globalThis as typeof globalThis & {
          __pacenotesRouteComputes?: number;
          __pacenotesRoutedLegs?: number;
          __pacenotesRouteDepartureTimes?: Array<string | null>;
          __pacenotesWaitForRoute?: (origin: string | null) => Promise<void>;
          __pacenotesRouteEndpoints?: Array<{
            originPlaceId: string | null;
            destinationPlaceId: string | null;
            travelMode: string;
          }>;
        };
        routeScope.__pacenotesRouteComputes = (routeScope.__pacenotesRouteComputes ?? 0) + 1;
        routeScope.__pacenotesRoutedLegs =
          (routeScope.__pacenotesRoutedLegs ?? 0) + 1 + intermediates.length;
        routeScope.__pacenotesRouteDepartureTimes?.push(departureTime?.toISOString() ?? null);
        routeScope.__pacenotesRouteEndpoints?.push({
          originPlaceId: origin.id ?? null,
          destinationPlaceId: destination.id ?? null,
          travelMode,
        });
        await routeScope.__pacenotesWaitForRoute?.(origin.id ?? null);
        if (departureTime && travelMode === "DRIVING" && routingPreference !== "TRAFFIC_AWARE") {
          throw new Error("Scheduled driving routes require traffic-aware routing");
        }
        (
          routeScope as typeof routeScope & {
            __pacenotesRouteLanguages?: string[];
          }
        ).__pacenotesRouteLanguages?.push(language ?? "");
        if (travelMode === "TRANSIT") return { routes: [] };
        if (intermediates.length) {
          if (intermediates.length > 25) throw new Error("Too many waypoints");
          const stops = [origin, ...intermediates.map(({ location }) => location), destination];
          const legs = stops.flatMap((to, index) => {
            const from = stops[index - 1];
            if (!from) return [];
            return [
              {
                distanceMeters: 1_000,
                durationMillis: routeDurationMillis(from, to),
                path: [from, to].map((stop) => ({ toJSON: () => routeCoordinates(stop) })),
              },
            ];
          });
          return { routes: [{ legs }] };
        }
        return {
          routes: [
            {
              path:
                destination.id === "no-detail-end"
                  ? [
                      {
                        toJSON: () => ({ lat: origin.location.lat(), lng: origin.location.lng() }),
                      },
                      { toJSON: () => ({ lat: 37.05, lng: 141.08 }) },
                      {
                        toJSON: () => ({
                          lat: destination.location.lat(),
                          lng: destination.location.lng(),
                        }),
                      },
                    ]
                  : [
                      { toJSON: () => routeCoordinates(origin) },
                      { toJSON: () => routeCoordinates(destination) },
                    ],
              durationMillis: routeDurationMillis(origin, destination),
              distanceMeters: destination.id === "no-detail-end" ? null : 1_000,
            },
          ],
        };
      },
    };
    class MockDirectionsService {
      async route({
        origin,
        destination,
        travelMode,
        transitOptions,
      }: {
        origin: { placeId?: string; lat?: number; lng?: number };
        destination: { placeId?: string; lat?: number; lng?: number };
        travelMode: string;
        transitOptions?: { departureTime?: Date };
      }) {
        const routeScope = globalThis as typeof globalThis & {
          __pacenotesDirectionsComputes?: number;
        };
        routeScope.__pacenotesDirectionsComputes =
          (routeScope.__pacenotesDirectionsComputes ?? 0) + 1;
        if (travelMode !== "TRANSIT") throw new Error("Directions fallback is transit-only");
        if (origin.placeId !== "route-mode-museum" || destination.placeId !== "route-mode-cafe") {
          throw new Error("Directions fallback requires Place ID endpoints");
        }
        if (transitOptions) throw new Error("Unscheduled transit must omit provider time");
        return {
          routes: [
            {
              overview_path: [
                {
                  lat: () => 35.6762,
                  lng: () => 139.6503,
                },
              ],
              legs: [
                {
                  duration: { value: 25 * 60 },
                  distance: { value: 1_000 },
                },
              ],
            },
          ],
        };
      }
    }
    const scope = globalThis as typeof globalThis & {
      __pacenotesMapConstructions?: number;
      __pacenotesMarkerConstructions?: number;
      __pacenotesRouteComputes?: number;
      __pacenotesDirectionsComputes?: number;
      __pacenotesRouteDepartureTimes?: Array<string | null>;
      __pacenotesRouteEndpoints?: Array<{
        originPlaceId: string | null;
        destinationPlaceId: string | null;
        travelMode: string;
      }>;
      __pacenotesRoutePolylines?: number;
      __pacenotesRoutePolylineConstructions?: number;
      __pacenotesTransportPolylines?: number;
      __pacenotesDashedTransportPolylines?: number;
      __pacenotesPolylineOptions?: Array<{
        dashPath: unknown;
        dashOpacity: number | undefined;
        path: unknown[];
        strokeOpacity: number | undefined;
      }>;
      __pacenotesAutocompleteLanguages?: string[];
      __pacenotesPlaceLanguages?: string[];
      __pacenotesRouteLanguages?: string[];
    };
    scope.__pacenotesMapConstructions = 0;
    scope.__pacenotesRouteComputes = 0;
    scope.__pacenotesRouteDepartureTimes = [];
    scope.__pacenotesRouteEndpoints = [];
    scope.__pacenotesDirectionsComputes = 0;
    scope.__pacenotesRoutePolylines = 0;
    scope.__pacenotesMarkerConstructions = 0;
    scope.__pacenotesTransportPolylines = 0;
    scope.__pacenotesPolylineOptions = [];
    scope.__pacenotesDashedTransportPolylines = 0;
    scope.__pacenotesRoutePolylineConstructions = 0;
    scope.__pacenotesAutocompleteLanguages = [];
    scope.__pacenotesPlaceLanguages = [];
    scope.__pacenotesRouteLanguages = [];
    globalThis.google = {
      maps: {
        Map: MockMap,
        LatLng: MockLatLng,
        LatLngBounds: MockLatLngBounds,
        marker: { AdvancedMarkerElement: MockAdvancedMarkerElement },
        OverlayView: MockOverlayView,
        event: {
          clearInstanceListeners(): void {},
          removeListener(): void {},
          trigger(): void {},
        },
        importLibrary: async (name: string) => {
          if (name === "places") {
            return {
              PlaceAutocompleteElement: MockPlaceAutocompleteElement,
              Place: MockPlace,
              PlaceDetailsElement: MockPlaceDetailsElement,
            };
          }
          if (name === "maps") return { Map: MockMap, Polyline: MockPolyline };
          if (name === "marker") return { AdvancedMarkerElement: MockAdvancedMarkerElement };
          if (name === "routes")
            return {
              Route: MockRoute,
              DirectionsService: MockDirectionsService,
              RoutingPreference: { TRAFFIC_AWARE: "TRAFFIC_AWARE" },
              TravelMode: { TRANSIT: "TRANSIT" },
            };
          return {};
        },
      },
    } as unknown as typeof google;
  }, cluster);
}

export function cameraView(page: Page) {
  return page.evaluate(() => {
    const map = (
      globalThis as typeof globalThis & {
        __pacenotesMap?: {
          center?: { lat: number; lng: number };
          zoom: number;
          frames: { center: { lat: number; lng: number }; zoom: number }[];
          host: HTMLElement;
        };
      }
    ).__pacenotesMap;
    if (!map?.center) return null;
    const rect = map.host.getBoundingClientRect();
    let bottom = rect.bottom;
    for (const panel of document.querySelectorAll('.planner-panel, [role="dialog"]')) {
      const box = panel.getBoundingClientRect();
      if (
        box.right > rect.left &&
        box.top > rect.top &&
        getComputedStyle(panel).visibility === "visible"
      )
        bottom = Math.min(bottom, box.top);
    }
    const scale = (256 * 2 ** map.zoom) / (2 * Math.PI);
    const centerY = Math.asinh(Math.tan((map.center.lat * Math.PI) / 180));
    const latitude = (y: number) =>
      (Math.atan(Math.sinh(centerY + (rect.top + rect.height / 2 - y) / scale)) * 180) / Math.PI;
    return {
      lng: map.center.lng,
      visibleLat: latitude((rect.top + bottom) / 2),
      north: latitude(rect.top + 36),
      south: latitude(bottom - 12),
      zoom: map.zoom,
      frames: map.frames,
    };
  });
}
