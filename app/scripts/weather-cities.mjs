// unzip -p cities5000.zip cities5000.txt | node scripts/weather-cities.mjs
// GeoNames https://download.geonames.org/export/dump/cities5000.zip, CC BY 4.0.
// Select the largest town in each 0.2 degree cell and keep its name and centre.
import { mkdir, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline";

const output = new URL("../public/weather/cities/", import.meta.url);
const cells = new Map();
for await (const line of createInterface({ input: process.stdin })) {
  const fields = line.split("\t");
  const name = fields[1];
  const latitude = Number(fields[4]);
  const longitude = Number(fields[5]);
  const population = Number(fields[14]);
  if (!name || !Number.isFinite(latitude + longitude + population)) throw new Error("Invalid city");
  const key = `${Math.floor((latitude + 90) * 5)},${Math.floor((longitude + 180) * 5)}`;
  const current = cells.get(key);
  if (!current || population > current.population) {
    cells.set(key, { latitude, longitude, name, population });
  }
}
if (!cells.size) throw new Error("Missing GeoNames data");
await mkdir(output, { recursive: true });
const cities = [...cells.values()].sort(
  (a, b) => a.latitude - b.latitude || a.longitude - b.longitude,
);
// One degree of overlap covers the 100 km search radius at each band edge.
for (let south = -90; south < 90; south += 10) {
  const rows = cities.filter(({ latitude }) => latitude >= south - 1 && latitude <= south + 11);
  if (!rows.length) continue;
  await writeFile(
    new URL(`${south}.tsv`, output),
    rows
      .map(
        ({ latitude, longitude, name }) =>
          `${latitude.toFixed(3)}\t${longitude.toFixed(3)}\t${name}\n`,
      )
      .join(""),
  );
}
