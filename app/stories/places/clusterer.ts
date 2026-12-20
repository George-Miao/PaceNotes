import { type AdvancedMarkerElement, LatLngBounds, type OfflineMap } from "./map";

type Cluster = {
  count: number;
  markers: AdvancedMarkerElement[];
  position: google.maps.LatLngLiteral;
  bounds: LatLngBounds;
};

type Options = {
  map: OfflineMap;
  markers?: AdvancedMarkerElement[];
  renderer: { render: (cluster: Cluster, stats: null, map: OfflineMap) => AdvancedMarkerElement };
};

// The real clusterer requires Google's OverlayView. Use screen distance on the
// offline projection, still delegating all pin and stack rendering to the app.
export class MarkerClusterer {
  private map: OfflineMap;
  private renderer: Options["renderer"];
  private markers: Set<AdvancedMarkerElement>;
  private clusters: AdvancedMarkerElement[] = [];
  private resize: ResizeObserver;
  private frame = 0;
  private zoom: number;

  constructor({ map, markers, renderer }: Options) {
    this.map = map;
    this.renderer = renderer;
    this.markers = new Set(markers);
    this.zoom = map.getZoom();
    const canvas = map.getDiv();
    let width = canvas.clientWidth;
    let height = canvas.clientHeight;
    this.resize = new ResizeObserver(() => {
      if (width === canvas.clientWidth && height === canvas.clientHeight) return;
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      cancelAnimationFrame(this.frame);
      this.frame = requestAnimationFrame(() => map.refresh());
    });
    this.resize.observe(canvas);
    map.addEventListener("idle", this.onIdle);
    this.render();
  }

  private onIdle = () => {
    if (this.zoom === this.map.getZoom()) return;
    this.zoom = this.map.getZoom();
    this.render();
  };

  getProjection() {
    return {
      fromLatLngToContainerPixel: (point: google.maps.LatLngLiteral) => this.map.project(point),
    };
  }

  addMarker(marker: AdvancedMarkerElement) {
    this.markers.add(marker);
  }

  removeMarker(marker: AdvancedMarkerElement) {
    marker.map = null;
    this.markers.delete(marker);
  }

  clearMarkers() {
    for (const marker of this.markers) marker.map = null;
    this.markers.clear();
    this.render();
  }

  setMap(map: null) {
    if (map === null) {
      this.resize.disconnect();
      cancelAnimationFrame(this.frame);
      this.map.removeEventListener("idle", this.onIdle);
      this.clearMarkers();
    }
  }

  render() {
    for (const cluster of this.clusters) cluster.map = null;
    this.clusters.length = 0;
    const groups = new Map<AdvancedMarkerElement, AdvancedMarkerElement[]>();
    for (const marker of this.markers) {
      const { x, y } = this.map.project(marker.position);
      let nearby: AdvancedMarkerElement[] | undefined;
      for (const [other, group] of groups) {
        const point = this.map.project(other.position);
        if (Math.hypot(point.x - x, point.y - y) < 36) {
          nearby = group;
          break;
        }
      }
      if (nearby) nearby.push(marker);
      else groups.set(marker, [marker]);
    }
    for (const [first, markers] of groups) {
      if (markers.length === 1) {
        first.map = this.map;
        continue;
      }
      const bounds = new LatLngBounds();
      for (const marker of markers) {
        marker.map = null;
        bounds.extend(marker.position);
      }
      const cluster = this.renderer.render(
        { markers, bounds, count: markers.length, position: first.position },
        null,
        this.map,
      );
      cluster.map = this.map;
      cluster.node.onclick = () => this.map.fitBounds(bounds);
      this.clusters.push(cluster);
    }
  }
}
