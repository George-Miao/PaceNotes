export type Target = { x: number; y: number; zoom: number };

export function flyTo(
  { x, y, zoom }: Target,
  next: Target,
  area: { width: number; height: number },
  move: (position: Target) => void,
) {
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
  if (distance < 0.00001 || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    move(next);
    return;
  }
  const duration = Math.min(1100, 280 + 100 * distance);
  const scale = size / Math.sinh(distance);
  let start: number | undefined;
  let frame = requestAnimationFrame(tick);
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
  return {
    stop() {
      cancelAnimationFrame(frame);
      frame = 0;
    },
    get moving() {
      return frame !== 0;
    },
  };
}
