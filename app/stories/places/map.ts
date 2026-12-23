import { latitudeAt, worldY } from "~/components/places/map-camera";
import { kyoto } from "./fixtures";
import streets from "./kyoto.svg";

type Point = google.maps.LatLngLiteral;
const origin = { lat: kyoto.latitude, lng: kyoto.longitude };

export class LatLngBounds {
  north = -90;
  south = 90;
  east = -180;
  west = 180;

  extend({ lat, lng }: Point) {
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

  contains({ lat, lng }: Point) {
    return lat >= this.south && lat <= this.north && lng >= this.west && lng <= this.east;
  }
}

// The illustrated map shares the production camera's world coordinates.
export class OfflineMap extends EventTarget {
  private center: Point;
  private scale: number;
  private canvas: HTMLDivElement;

  constructor(canvas: HTMLDivElement, { center = origin, zoom }: { center?: Point; zoom: number }) {
    super();
    if (canvas.closest("[data-map-unavailable]")) throw new Error("Map unavailable");
    this.canvas = canvas;
    this.center = center;
    this.scale = 256 * 2 ** zoom;
    Object.assign(canvas.style, {
      position: "relative",
      overflow: "hidden",
      isolation: "isolate",
      backgroundImage: `url("${streets}")`,
      touchAction: "none",
      cursor: "grab",
    });
    canvas.tabIndex = 0;
    canvas.setAttribute("aria-label", "Offline map. Use arrows to pan and + or − to zoom.");
    let drag: { x: number; y: number } | undefined;
    canvas.onpointerdown = (event) => {
      if (event.target !== canvas) return;
      canvas.setPointerCapture(event.pointerId);
      drag = { x: event.clientX, y: event.clientY };
    };
    canvas.onpointermove = (event) => {
      if (!drag) return;
      this.pan(event.clientX - drag.x, event.clientY - drag.y);
      drag = { x: event.clientX, y: event.clientY };
    };
    canvas.onlostpointercapture = () => {
      drag = undefined;
    };
    canvas.onclick = (event) => {
      if (event.target === canvas) this.dispatchEvent(new Event("click"));
    };
    canvas.onkeydown = (event) => {
      if (event.key === "+" || event.key === "=") this.zoom(1);
      else if (event.key === "-") this.zoom(-1);
      else if (event.key === "ArrowUp") this.pan(0, 64);
      else if (event.key === "ArrowDown") this.pan(0, -64);
      else if (event.key === "ArrowLeft") this.pan(64, 0);
      else if (event.key === "ArrowRight") this.pan(-64, 0);
      else return;
      event.preventDefault();
    };
    this.refresh();
  }

  getDiv() {
    return this.canvas;
  }

  addListener(type: string, callback: EventListener) {
    this.addEventListener(type, callback);
    return { remove: () => this.removeEventListener(type, callback) };
  }

  getCenter() {
    return { lat: () => this.center.lat, lng: () => this.center.lng };
  }

  getZoom() {
    return Math.log2(this.scale / 256);
  }

  getBounds() {
    const width = (180 * this.canvas.clientWidth) / this.scale;
    const height = this.canvas.clientHeight / this.scale / 2;
    const { lat, lng } = this.center;
    return new LatLngBounds()
      .extend({ lat: latitudeAt(worldY(lat) - height), lng: lng + width })
      .extend({ lat: latitudeAt(worldY(lat) + height), lng: lng - width });
  }

  project({ lat, lng }: Point) {
    return {
      x: this.canvas.clientWidth / 2 + ((lng - this.center.lng) * this.scale) / 360,
      y: this.canvas.clientHeight / 2 + (worldY(lat) - worldY(this.center.lat)) * this.scale,
    };
  }

  moveCamera({ center, zoom }: { center: Point; zoom: number }) {
    this.center = center;
    this.scale = 256 * 2 ** zoom;
    this.refresh();
  }

  private pan(x: number, y: number) {
    this.center = {
      lat: latitudeAt(worldY(this.center.lat) + y / this.scale),
      lng: this.center.lng - (360 * x) / this.scale,
    };
    this.refresh();
  }

  private zoom(delta: number) {
    this.scale = 256 * 2 ** Math.max(0, Math.min(21, this.getZoom() + delta));
    this.refresh();
  }

  refresh() {
    const size = 2400 * (this.scale / (360 * 16_000));
    const { x, y } = this.project(origin);
    this.canvas.style.backgroundSize = `${size}px`;
    this.canvas.style.backgroundPosition = `${x - size / 2}px ${y - size / 2}px`;
    this.dispatchEvent(new Event("idle"));
  }
}

export class AdvancedMarkerElement {
  readonly position: Point;
  readonly node = document.createElement("div");
  private owner: OfflineMap | null = null;
  private draw = () => {
    if (!this.owner) return;
    const { x, y } = this.owner.project(this.position);
    this.node.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
  };

  constructor(options: {
    map?: OfflineMap;
    content: HTMLElement;
    position: Point;
    title: string;
    zIndex?: number;
  }) {
    this.position = options.position;
    this.node.style.position = "absolute";
    this.node.style.inset = "0 auto auto 0";
    this.node.append(options.content);
    this.title = options.title;
    this.zIndex = options.zIndex ?? 0;
    this.map = options.map ?? null;
  }

  get map() {
    return this.owner;
  }

  set map(map: OfflineMap | null) {
    if (this.owner === map) return;
    this.owner?.removeEventListener("idle", this.draw);
    this.node.remove();
    this.owner = map;
    if (map) {
      map.addEventListener("idle", this.draw);
      map.getDiv().append(this.node);
      this.draw();
    }
  }

  set title(title: string) {
    this.node.title = title;
  }

  set zIndex(value: number) {
    this.node.style.zIndex = String(value);
  }

  addListener(type: string, callback: EventListener) {
    this.node.addEventListener(type, callback);
    return { remove: () => this.node.removeEventListener(type, callback) };
  }
}

class Polyline {
  private svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  private line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
  private map: OfflineMap | null = null;
  private path: Point[];
  private draw = () => {
    const map = this.map;
    if (!map) return;
    const points = this.path.map((point) => {
      const { x, y } = map.project(point);
      return `${x},${y}`;
    });
    this.line.setAttribute("points", points.join(" "));
  };

  constructor({
    map,
    path,
    ...options
  }: { map: OfflineMap; path: Point[] } & Omit<google.maps.PolylineOptions, "map" | "path">) {
    this.path = path;
    Object.assign(this.svg.style, {
      position: "absolute",
      inset: "0",
      width: "100%",
      height: "100%",
      pointerEvents: "none",
    });
    this.svg.append(this.line);
    this.setOptions(options);
    this.setMap(map);
  }

  setOptions(options: google.maps.PolylineOptions) {
    this.line.style.fill = "none";
    this.line.style.stroke = options.strokeColor ?? "currentColor";
    this.line.style.strokeWidth = String(options.strokeWeight ?? 4);
    this.line.style.strokeDasharray = options.icons?.length ? "8 8" : "none";
    this.line.style.strokeOpacity = String(
      options.icons?.length ? 1 : (options.strokeOpacity ?? 1),
    );
  }

  setMap(map: OfflineMap | null) {
    this.map?.removeEventListener("idle", this.draw);
    this.svg.remove();
    this.map = map;
    if (map) {
      map.addEventListener("idle", this.draw);
      map.getDiv().prepend(this.svg);
      this.draw();
    }
  }
}

export async function loadMapsLibrary() {
  const event = { trigger: (map: OfflineMap) => map.refresh() };
  Object.assign(globalThis, { google: { maps: { LatLngBounds, event } } });
  return { Map: OfflineMap, Polyline };
}

export async function loadMarkerLibrary() {
  return { AdvancedMarkerElement };
}
