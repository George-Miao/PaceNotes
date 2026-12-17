function covers(rect: DOMRect | undefined, x: number, y: number) {
  return rect !== undefined && x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;
}

export function watchRestaurantViewport(
  map: google.maps.Map,
  overlay: google.maps.OverlayView,
  details: HTMLElement | null,
  report: (inView: (lat: number, lng: number) => boolean) => void,
) {
  const canvas = map.getDiv();
  const sheet = canvas.closest("[data-map-scope]")?.querySelector(".planner-panel");
  const viewport = window.visualViewport;
  const update = () => {
    const projection = overlay.getProjection();
    if (!projection) return;
    const bounds = canvas.getBoundingClientRect();
    const left = viewport?.offsetLeft ?? 0;
    const top = viewport?.offsetTop ?? 0;
    const right = left + (viewport?.width ?? window.innerWidth);
    const bottom = top + (viewport?.height ?? window.innerHeight);
    const itinerary =
      sheet && getComputedStyle(sheet).visibility === "visible"
        ? sheet.getBoundingClientRect()
        : undefined;
    const panel = details?.getBoundingClientRect();
    report((lat, lng) => {
      const point = projection.fromLatLngToContainerPixel({ lat, lng });
      if (!point) return false;
      const x = bounds.left + point.x;
      const y = bounds.top + point.y;
      return (
        x >= left &&
        x < right &&
        y >= top &&
        y < bottom &&
        covers(bounds, x, y) &&
        !covers(itinerary, x, y) &&
        !covers(panel, x, y)
      );
    });
  };

  const resize = new ResizeObserver(update);
  resize.observe(canvas);
  if (sheet) resize.observe(sheet);
  if (details) resize.observe(details);
  // The drawer can slide without resizing, including when it first opens.
  const moved = (event: TransitionEvent) => {
    if (event.target === details && event.propertyName === "transform") update();
  };
  details?.addEventListener("transitionend", moved);
  viewport?.addEventListener("resize", update);
  viewport?.addEventListener("scroll", update);
  const idle = map.addListener("idle", update);
  // The layer can be enabled after the last map idle event.
  const ready = !overlay.getProjection()
    ? google.maps.event.addListenerOnce(overlay, "clusteringend", update)
    : null;
  return () => {
    ready?.remove();
    idle.remove();
    resize.disconnect();
    details?.removeEventListener("transitionend", moved);
    viewport?.removeEventListener("resize", update);
    viewport?.removeEventListener("scroll", update);
  };
}
