import { Icon } from "@iconify/react";
import focusIcon from "@iconify-icons/lucide/focus";
import minusIcon from "@iconify-icons/lucide/minus";
import plusIcon from "@iconify-icons/lucide/plus";
import { type CSSProperties, useCallback, useMemo } from "react";
import type { GooglePlaceView } from "~/features/google/google";
import { type Location, worldBounds, worldPoint } from "~/features/google/mercator";
import type { OfflineMap as SavedMap } from "~/features/offline/map";
import type { MapStop } from "~/features/routing/model";
import { useTripText } from "~/features/trip/language";
import styles from "./OfflineMap.module.css";
import { type Camera, coverage, near, pixels, type TileLayer, tileLayer } from "./offline-camera";
import { useOfflineCamera } from "./useOfflineCamera";

export default function OfflineMap({
  map,
  stops,
  destination,
  focus,
  selectedPlaceId,
  onSelect,
}: {
  map: SavedMap;
  stops: MapStop[];
  destination: GooglePlaceView | undefined;
  focus: readonly Location[] | null;
  selectedPlaceId: string | null;
  onSelect: (stop: MapStop) => void;
}) {
  const text = useTripText();
  const layer = useMemo(() => tileLayer(map.tiles), [map.tiles]);
  const bounds = useMemo(
    () => worldBounds(stops.length ? stops : destination ? [destination] : map.places),
    [stops, destination, map.places],
  );
  const pins = useMemo(() => stops.map((stop) => ({ stop, ...worldPoint(stop) })), [stops]);
  const { shell, host, controls, camera } = useOfflineCamera(layer, bounds, focus);
  const scale = camera ? pixels(camera.zoom) : 0;

  return (
    <div ref={shell} className={styles.shell} role="application" aria-label={text("tripMap")}>
      <div ref={host} className={styles.viewport}>
        {camera && <Tiles layer={layer} camera={camera} />}
        {camera &&
          pins.map(({ stop, x, y }) => {
            const left = camera.width / 2 + (near(x, camera.x) - camera.x) * scale;
            const top = camera.height / 2 + (y - camera.y) * scale;
            if (left < 0 || left > camera.width || top < 0 || top > camera.height) return null;
            const selected = stop.placeId === selectedPlaceId;
            return (
              <button
                key={stop.id}
                type="button"
                className={`map-number-marker ${styles.marker}${selected ? " is-selected" : ""}`}
                aria-label={text("stopLabel", { index: stop.index, label: stop.label })}
                aria-current={selected}
                style={
                  {
                    left,
                    top,
                    "--marker-color": stop.color,
                    "--marker-text-color": stop.textColor,
                  } as CSSProperties
                }
                onClick={() => onSelect(stop)}
              >
                <span>{stop.index}</span>
                {selected && <span className={styles.label}>{stop.label}</span>}
              </button>
            );
          })}
        {camera && camera.zoom > coverage(layer, camera).z + 2 && (
          <span className={styles.outside}>{text("outsideOfflineMap")}</span>
        )}
      </div>
      <div className={styles.controls}>
        <button
          type="button"
          className="icon-button"
          aria-label={text("zoomIn")}
          disabled={camera && camera.zoom >= layer.detail + 1}
          onClick={() => controls.current?.zoom(1)}
        >
          <Icon icon={plusIcon} />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={text("zoomOut")}
          disabled={camera && camera.zoom <= Math.max(0, layer.overview - 1)}
          onClick={() => controls.current?.zoom(-1)}
        >
          <Icon icon={minusIcon} />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={text("fitMap")}
          aria-keyshortcuts="Home ArrowLeft ArrowRight ArrowUp ArrowDown + -"
          onClick={() => controls.current?.reset()}
        >
          <Icon icon={focusIcon} />
        </button>
      </div>
      <div className={styles.attribution}>
        <strong translate="no">Google Maps</strong>
        <span>{map.attribution}</span>
      </div>
    </div>
  );
}

function Tiles({ layer, camera }: { layer: TileLayer; camera: Camera }) {
  const scale = pixels(camera.zoom);
  const west = camera.x - camera.width / (2 * scale);
  const east = camera.x + camera.width / (2 * scale);
  const level = Math.max(layer.overview, Math.ceil(camera.zoom));
  const images = [];
  // Paint coarse tiles first. Higher zooms may only cover individual stops.
  for (const tile of layer.ordered) {
    if (tile.z > level) break;
    const size = tile.size * scale;
    const top = camera.height / 2 + (tile.y - camera.y) * scale;
    if (top + size <= 0 || top >= camera.height) continue;
    for (let wrap = Math.floor(west - tile.x); tile.x + wrap < east; wrap++) {
      const left = (tile.x + wrap - west) * scale;
      if (left + size <= 0) continue;
      images.push(
        <Tile
          key={`${tile.key}/${wrap}`}
          image={tile.image}
          zoom={tile.z}
          transform={`translate(${left}px, ${top}px) scale(${(size + 0.5) / 256})`}
        />,
      );
    }
  }
  return images;
}

function Tile({ image, zoom, transform }: { image: Blob; zoom: number; transform: string }) {
  const attach = useCallback(
    (element: HTMLImageElement | null) => {
      if (!element) return;
      const url = URL.createObjectURL(image);
      element.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [image],
  );
  return (
    <img
      ref={attach}
      className={styles.tile}
      alt=""
      draggable={false}
      width={256}
      height={256}
      data-zoom={zoom}
      style={{ transform }}
    />
  );
}
