export type Location = { latitude: number; longitude: number };
export type WorldBounds = { left: number; right: number; top: number; bottom: number };

// Google Maps uses a 256px Web Mercator world at zoom zero.
export function worldY(latitude: number) {
  const radians = (Math.max(-85.051129, Math.min(85.051129, latitude)) * Math.PI) / 180;
  return 0.5 - Math.asinh(Math.tan(radians)) / (2 * Math.PI);
}

export function latitudeAt(y: number) {
  return (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
}

export function worldPoint({ latitude, longitude }: Location) {
  return { x: ((longitude + 180) / 360) % 1, y: Math.max(0, Math.min(1, worldY(latitude))) };
}

// Cut the world in the largest empty arc, not necessarily at the date line.
export function worldBounds(points: readonly Location[]): WorldBounds {
  const xs: number[] = [];
  let top = 1;
  let bottom = 0;
  for (const point of points) {
    const { x, y } = worldPoint(point);
    xs.push(x);
    top = Math.min(y, top);
    bottom = Math.max(y, bottom);
  }
  xs.sort((a, b) => a - b);
  let left = xs[0] ?? 0;
  let right = xs.at(-1) ?? 1;
  let gap = 1 + left - right;
  let previous = left;
  for (const x of xs) {
    if (x - previous > gap) {
      gap = x - previous;
      left = x;
      right = previous + 1;
    }
    previous = x;
  }
  return { left, right, top, bottom };
}
