type Point = google.maps.LatLngLiteral;
type Position = Point | { latitude: number; longitude: number };
type Target = { x: number; y: number; zoom: number };

// Google Maps uses a 256px Web Mercator world at zoom zero.
export function worldY(latitude: number) {
  const radians = (Math.max(-85.051129, Math.min(85.051129, latitude)) * Math.PI) / 180;
  return 0.5 - Math.asinh(Math.tan(radians)) / (2 * Math.PI);
}

export function latitudeAt(y: number) {
  return (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
}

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
  let frame = 0;
  let target: Target | undefined;

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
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
    cancelAnimationFrame(frame);
    frame = 0;
    target = next;
    const center = map.getCenter();
    const zoom = map.getZoom();
    if (!center || zoom === undefined || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      move(next);
      return;
    }

    const x = center.lng() / 360;
    const y = worldY(center.lat());
    const dx = next.x - x - Math.round(next.x - x);
    const dy = next.y - y;
    // Interpolate position and visible span together (van Wijk and Nuij). Long
    // jumps pull back before approaching the pin, rather than racing past it.
    const size = Math.min(area.width, area.height) / 256;
    const from = size / 2 ** zoom;
    const to = size / 2 ** next.zoom;
    const distance = Math.acosh(
      Math.max(1, (from ** 2 + to ** 2 + 4 * (dx ** 2 + dy ** 2)) / (2 * from * to)),
    );
    if (distance < 0.00001) return;
    const duration = Math.min(1100, 280 + 100 * distance);
    const scale = size / Math.sinh(distance);
    let start: number | undefined;
    function tick(now: number) {
      start ??= now;
      const t = (now - start) / duration;
      if (t >= 1) {
        frame = 0;
        move(next);
        return;
      }
      const progress = t * t * (3 - 2 * t);
      const a = Math.sinh((1 - progress) * distance) / from;
      const b = Math.sinh(progress * distance) / to;
      const pan = b / (a + b);
      move({ x: x + dx * pan, y: y + dy * pan, zoom: Math.max(0, Math.log2(scale * (a + b))) });
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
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
      return frame !== 0;
    },
  };
}
