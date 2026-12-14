import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const publicDirectory = new URL("../.output/public/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL(".vite/manifest.json", publicDirectory), "utf8"));
const route = "src/routes/trips.$tripId.tsx?tsr-split=component";
const planner = "src/components/planner/Workspace.tsx";
const map = "src/components/places/TripMap.tsx";

function staticGraph(roots) {
  const chunks = new Set(roots);
  for (const key of chunks) {
    if (!manifest[key]) throw new Error(`Missing client chunk: ${key}`);
    for (const dependency of manifest[key].imports ?? []) chunks.add(dependency);
  }
  return chunks;
}

function gzipBytes(chunks) {
  let bytes = 0;
  for (const key of chunks) {
    bytes += gzipSync(readFileSync(new URL(manifest[key].file, publicDirectory))).byteLength;
  }
  return bytes;
}

function check(label, bytes, maximumKiB) {
  const kibibytes = bytes / 1024;
  if (kibibytes > maximumKiB) {
    throw new Error(
      `${label} is ${kibibytes.toFixed(1)} KiB compressed; limit is ${maximumKiB} KiB`,
    );
  }
  console.log(`${label}: ${kibibytes.toFixed(1)} KiB compressed (limit ${maximumKiB} KiB)`);
}

const entries = Object.keys(manifest).filter((key) => manifest[key].isEntry);
if (!entries.length) throw new Error("Missing application entry");
const shell = staticGraph(entries);
const nativeTrip = staticGraph([route, planner]);
// A conditional date polyfill is a startup dependency on browsers without Temporal.
const temporalFallbacks = [...nativeTrip].flatMap((key) =>
  (manifest[key].dynamicImports ?? []).filter((id) =>
    /\/(?:@js-temporal\/polyfill|temporal-polyfill)\//.test(id),
  ),
);
const trip = staticGraph([...nativeTrip, ...temporalFallbacks]);
if (trip.has(map)) throw new Error("The planner imports the map before its lazy boundary");
const initialBytes = gzipBytes(shell);
const routeBytes = gzipBytes(trip.difference(shell));
check("Application shell", initialBytes, 150);
check(
  "Planner route with native Temporal (after shell)",
  gzipBytes(nativeTrip.difference(shell)),
  250,
);
check("Planner route without native Temporal (after shell)", routeBytes, 250);
check("Lazy map (additional JS after planner)", gzipBytes(staticGraph([map]).difference(trip)), 50);
console.log(
  `Cold planner including shell: ${((initialBytes + routeBytes) / 1024).toFixed(1)} KiB compressed`,
);
