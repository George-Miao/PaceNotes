import { latitudeAt, worldY } from "~/features/google/mercator";
import { flyTo, type Target } from "./camera-flight";

type Point = google.maps.LatLngLiteral;
type Position = Point | { latitude: number; longitude: number };

function visibleArea(canvas: HTMLElement, sheet: Element | null, details: HTMLElement | null) {
  const rect = canvas.getBoundingClientRect();
  const viewport = window.visualViewport;
  const x = viewport?.offsetLeft ?? 0;
  const y = viewport?.offsetTop ?? 0;
  const left = Math.max(rect.left, x);
  const right = Math.min(rect.right, x + (viewport?.width ?? window.innerWidth));
  const top = Math.max(rect.top, y);
  let bottom = Math.min(rect.bottom, y + (viewport?.height ?? window.innerHeight));
  if (sheet && getComputedStyle(sheet).visibility === "visible") {
    const panel = sheet.getBoundingClientRect();
    if (panel.right > left && panel.left < right && panel.bottom > top) {
      bottom = Math.min(bottom, panel.top);
    }
  }
  if (details?.isConnected) {
    // The portalled drawer slides up. Aim at its resting edge from frame one.
    const edge = details.closest(".map-shell")
      ? details.getBoundingClientRect().top
      : window.innerHeight - details.offsetHeight;
    bottom = Math.min(bottom, edge);
  }
  return {
    width: right - left,
    height: bottom - top,
    dx: (rect.left + rect.right - left - right) / 2,
    dy: (rect.top + rect.bottom - top - bottom) / 2,
  };
}

function fitTarget(
  { west, east, north, south }: google.maps.LatLngBoundsLiteral,
  { width, height, dx, dy }: ReturnType<typeof visibleArea>,
  pointZoom: number,
): Target {
  const spanX = (east - west + (east < west ? 360 : 0)) / 360;
  const top = worldY(north);
  const spanY = worldY(south) - top;
  const scale = Math.min(
    (width - Math.min(112, width * 0.6)) / spanX,
    (height - Math.min(112, height * 0.6)) / spanY,
  );
  const zoom = Number.isFinite(scale)
    ? Math.max(0, Math.min(21, Math.log2(scale / 256)))
    : pointZoom;
  const pixels = 256 * 2 ** zoom;
  return { x: west / 360 + spanX / 2 + dx / pixels, y: top + spanY / 2 + dy / pixels, zoom };
}

export function createMapCamera(map: google.maps.Map) {
  const canvas = map.getDiv();
  let sheet: Element | null = null;
  let details: HTMLElement | null = null;
  let bounds: google.maps.LatLngBoundsLiteral | undefined;
  let pointZoom = 12;
  let flight: ReturnType<typeof flyTo>;
  let target: Target | undefined;

  function stop() {
    flight?.stop();
    target = undefined;
    bounds = undefined;
  }

  function move({ x, y, zoom }: Target) {
    map.moveCamera({ center: { lat: latitudeAt(y), lng: x * 360 }, zoom });
  }

  function update() {
    if (!bounds) return;
    const area = visibleArea(canvas, sheet, details);
    if (area.width <= 0 || area.height <= 0) return;
    const next = fitTarget(bounds, area, pointZoom);
    if (target && target.x === next.x && target.y === next.y && target.zoom === next.zoom) return;
    flight?.stop();
    target = next;
    const center = map.getCenter();
    const zoom = map.getZoom();
    if (!center || zoom === undefined) {
      move(next);
      return;
    }
    flight = flyTo({ x: center.lng() / 360, y: worldY(center.lat()), zoom }, next, area, move);
  }

  function fit(positions: Iterable<Position>) {
    const box = new google.maps.LatLngBounds();
    for (const point of positions) {
      box.extend("lat" in point ? point : { lat: point.latitude, lng: point.longitude });
    }
    bounds = box.toJSON();
    pointZoom = map.getZoom() ?? 12;
    update();
  }

  function expand(cluster: { bounds: google.maps.LatLngBounds | undefined }) {
    const box = cluster.bounds;
    if (!box) return;
    bounds = box.toJSON();
    // Coincident markers only separate above the clusterer's maximum zoom.
    pointZoom = 21;
    update();
  }

  function observe(panel: HTMLElement | null) {
    sheet = canvas.closest("[data-map-scope]")?.querySelector(".planner-panel") ?? null;
    details = panel;
    const resize = new ResizeObserver(update);
    resize.observe(canvas);
    if (sheet) resize.observe(sheet);
    if (details) resize.observe(details);
    const viewport = window.visualViewport;
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    const gestures = ["pointerdown", "wheel", "keydown"];
    for (const event of gestures) canvas.addEventListener(event, stop, true);
    return () => {
      resize.disconnect();
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      for (const event of gestures) canvas.removeEventListener(event, stop, true);
      sheet = null;
      details = null;
    };
  }

  return {
    fit,
    expand,
    observe,
    stop,
    get moving() {
      return flight?.moving ?? false;
    },
  };
}
