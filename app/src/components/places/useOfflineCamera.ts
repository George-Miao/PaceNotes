import { useLayoutEffect, useRef, useState } from "react";
import { type Location, type WorldBounds, worldBounds } from "~/features/google/mercator";
import { flyTo } from "./camera-flight";
import { type Camera, coverage, fitCamera, pixels, type TileLayer } from "./offline-camera";

export function useOfflineCamera(
  layer: TileLayer,
  { left, right, top, bottom }: WorldBounds,
  focus: readonly Location[] | null,
) {
  const shell = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const controls = useRef<{ zoom: (delta: number) => void; reset: () => void } | null>(null);
  const [camera, setCamera] = useState<Camera>();
  const previousView = useRef<Camera | null>(null);

  useLayoutEffect(() => {
    const root = host.current;
    if (!root) return;
    const all = { left, right, top, bottom };
    let bounds: WorldBounds | null = focus?.length ? worldBounds(focus) : all;
    const width = root.clientWidth;
    const height = root.clientHeight;
    const last = previousView.current;
    const next = fitCamera(layer, bounds, width, height);
    let view = last && width && height ? { ...last, width, height } : next;
    let frame = 0;
    let target = view.zoom;
    let flight: ReturnType<typeof flyTo>;
    if (view === next) setCamera(view);
    else transition(next);

    function stop() {
      flight?.stop();
      cancelAnimationFrame(frame);
      frame = 0;
    }

    function transition(dest: Camera) {
      stop();
      flight = flyTo(view, dest, dest, (position) => {
        view = { ...dest, ...position };
        setCamera(view);
      });
    }

    function reset() {
      bounds = all;
      transition(fitCamera(layer, all, view.width, view.height));
    }

    const resize = new ResizeObserver(() => {
      const width = root.clientWidth;
      const height = root.clientHeight;
      if (!width || !height || (width === view.width && height === view.height)) return;
      stop();
      view = bounds ? fitCamera(layer, bounds, width, height) : { ...view, width, height };
      setCamera(view);
    });
    resize.observe(root);

    function limit(zoom: number) {
      const min = Math.min(view.zoom, Math.max(0, layer.overview - 1));
      return Math.min(layer.detail + 1, Math.max(min, zoom));
    }

    // Keep the same geographic point beneath the wheel cursor or moving pinch midpoint.
    function move(zoom: number, x: number, y: number, dx = 0, dy = 0) {
      bounds = null;
      const from = pixels(view.zoom);
      const to = pixels(zoom);
      const center = {
        x: view.x + x / from - (x + dx) / to,
        y: view.y + y / from - (y + dy) / to,
      };
      // Keep a useful underlay while dragging, even if finer detail is sparse.
      const minimum = Math.min(zoom - 2, coverage(layer, view).z);
      const next = coverage(layer, center, minimum);
      view = { ...view, x: next.x, y: next.y, zoom };
      setCamera(view);
    }

    function zoom(delta: number, x = 0, y = 0) {
      const previous = frame ? target : view.zoom;
      target = limit(previous + delta);
      if (target === previous) return;
      stop();
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
        move(target, x, y);
        return;
      }
      const start = performance.now();
      const from = view.zoom;
      function tick(now: number) {
        const t = Math.max(0, Math.min(1, (now - start) / 160));
        move(target + (from - target) * (1 - t) ** 3, x, y);
        frame = t < 1 ? requestAnimationFrame(tick) : 0;
      }
      frame = requestAnimationFrame(tick);
    }
    controls.current = { zoom, reset };

    const controller = new AbortController();
    const { signal } = controller;
    const pointers = new Map<number, PointerEvent>();
    root.addEventListener(
      "pointerdown",
      (event) => {
        if (event.button !== 0 || pointers.size === 2) return;
        stop();
        pointers.set(event.pointerId, event);
        // Leave a tap captured by its button until it becomes a drag.
        const pin = event.target instanceof Element && event.target.closest("button");
        (pin || root).setPointerCapture(event.pointerId);
        if (pointers.size === 2) {
          for (const id of pointers.keys()) root.setPointerCapture(id);
        }
      },
      { signal },
    );
    root.addEventListener(
      "pointermove",
      (event) => {
        const previous = pointers.get(event.pointerId);
        if (!previous) return;
        const dx = event.clientX - previous.clientX;
        const dy = event.clientY - previous.clientY;
        if (!root.hasPointerCapture(event.pointerId)) {
          if (Math.hypot(dx, dy) < 5) return;
          root.setPointerCapture(event.pointerId);
        }
        const [first, second] = pointers.values();
        const other = previous === first ? second : first;
        pointers.set(event.pointerId, event);
        if (!other) {
          move(view.zoom, 0, 0, dx, dy);
          return;
        }
        const distance = (point: PointerEvent) =>
          Math.max(1, Math.hypot(point.clientX - other.clientX, point.clientY - other.clientY));
        const rect = root.getBoundingClientRect();
        move(
          limit(view.zoom + Math.log2(distance(event) / distance(previous))),
          (previous.clientX + other.clientX - rect.left - rect.right) / 2,
          (previous.clientY + other.clientY - rect.top - rect.bottom) / 2,
          dx / 2,
          dy / 2,
        );
      },
      { signal },
    );
    const release = (event: PointerEvent) => pointers.delete(event.pointerId);
    root.addEventListener("pointerup", release, { signal });
    root.addEventListener("pointercancel", release, { signal });
    root.addEventListener(
      "lostpointercapture",
      (event) => {
        if (event.target === root) release(event);
      },
      { signal },
    );
    root.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        const rect = root.getBoundingClientRect();
        const unit = event.deltaMode === 0 ? 1 : event.deltaMode === 1 ? 16 : view.height;
        zoom(
          Math.max(-2, Math.min(2, (-event.deltaY * unit) / (event.ctrlKey ? 40 : 180))),
          event.clientX - (rect.left + rect.right) / 2,
          event.clientY - (rect.top + rect.bottom) / 2,
        );
      },
      { signal, passive: false },
    );
    shell.current?.addEventListener(
      "keydown",
      (event) => {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const dx = event.key === "ArrowLeft" ? 80 : event.key === "ArrowRight" ? -80 : 0;
        const dy = event.key === "ArrowUp" ? 80 : event.key === "ArrowDown" ? -80 : 0;
        if (dx || dy) {
          stop();
          move(view.zoom, 0, 0, dx, dy);
        } else if (event.key === "+" || event.key === "=") zoom(1);
        else if (event.key === "-") zoom(-1);
        else if (event.key === "Home") reset();
        else return;
        event.preventDefault();
      },
      { signal },
    );

    return () => {
      stop();
      previousView.current = view;
      controls.current = null;
      resize.disconnect();
      controller.abort();
    };
  }, [layer, left, right, top, bottom, focus]);

  return { shell, host, controls, camera };
}
