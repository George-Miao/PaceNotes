import type { ItineraryItem } from "~/features/trip/model";

// Several entries can share one pin. A transport can have a pin at each end.
export function mapEntry(item: ItineraryItem | undefined) {
  return {
    "data-map-place": item?.place?.placeId ?? item?.transport?.from?.placeId ?? "",
    "data-map-to": item?.transport?.to?.placeId,
  };
}

export function watchMapHover(host: HTMLElement, highlight: (places: string[]) => void) {
  const scope = host.closest<HTMLElement>("[data-map-scope]");
  if (!scope) return;
  let current: HTMLElement | null = null;
  let scrolling: number | undefined;
  const canHover = window.matchMedia("(any-hover: hover)");
  const update = (entry: HTMLElement | null) => {
    if (entry === current) return;
    current = entry;
    const { mapPlace, mapTo } = entry?.dataset ?? {};
    const places = mapPlace ? [mapPlace] : [];
    if (mapTo && mapTo !== mapPlace) places.push(mapTo);
    highlight(places);
  };
  const hoveredEntry = () => scope.querySelector<HTMLElement>("[data-map-place]:hover");
  const settle = () => {
    scrolling = undefined;
    update(hoveredEntry());
  };
  const scroll = (event: Event) => {
    if (
      !canHover.matches ||
      !(event.target instanceof Element) ||
      !event.target.classList.contains("planner-scroll")
    ) {
      return;
    }
    // A stationary pointer can cross many pins during a single wheel gesture.
    if (scrolling === undefined) update(null);
    else window.clearTimeout(scrolling);
    scrolling = window.setTimeout(settle, 100);
  };
  const over = (event: PointerEvent) => {
    if (event.pointerType === "touch" || scrolling !== undefined) return;
    if (!(event.target instanceof Element)) return;
    update(event.target.closest("[data-map-place]"));
  };
  const out = (event: PointerEvent) => {
    if (event.relatedTarget instanceof Node && current?.contains(event.relatedTarget)) return;
    update(null);
  };
  scope.addEventListener("pointerover", over);
  scope.addEventListener("pointerout", out);
  scope.addEventListener("scroll", scroll, true);
  update(hoveredEntry());
  return () => {
    window.clearTimeout(scrolling);
    scope.removeEventListener("scroll", scroll, true);
    scope.removeEventListener("pointerover", over);
    scope.removeEventListener("pointerout", out);
  };
}
