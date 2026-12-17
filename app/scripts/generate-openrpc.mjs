import { readFile, writeFile } from "node:fs/promises";
import { z } from "zod";
import {
  externalMethods,
  externalResults,
  externalVersion,
  requiresTrip,
  tripChangeSchema,
} from "../src/features/external/contract";

const tripId = "AbCdEfGhIjKlMnOpQrStUvWx";
const recordVersion = "a".repeat(64);
const examples = {
  "trip.create": {
    params: {
      idempotencyKey: "301755d9-1131-4c09-8c9d-018934fc1d1b",
      startDate: "2026-08-10",
      endDate: "2026-08-12",
      destination: { placeId: "ChIJexample" },
    },
    result: { id: tripId, url: `https://example.test/trips/${tripId}` },
  },
  "place.search": {
    params: { query: "Kyoto Station" },
    result: {
      places: [
        { placeId: "ChIJexample", displayName: "Kyoto Station", formattedAddress: "Kyoto, Japan" },
      ],
    },
  },
  "alternatives.update": {
    params: {
      expected: recordVersion,
      change: {
        kind: "create",
        id: "morning",
        name: "Morning train",
        dayId: "2026-08-10",
        optionId: "early",
        optionName: "Early train",
        itemIds: [],
      },
    },
    result: {
      kind: "alternatives",
      choices: [
        {
          id: "morning",
          name: "Morning train",
          dayId: "2026-08-10",
          parentOptionId: null,
          selectedId: "early",
          options: [{ id: "early", name: "Early train", note: "", placements: [] }],
        },
      ],
      items: {},
      order: [],
      version: "b".repeat(64),
    },
  },
  "item.reorder": {
    params: { expected: recordVersion, order: ["example-item"] },
    result: { order: ["example-item"], version: recordVersion },
  },
};

const errors = [
  {
    code: -32602,
    message: "INVALID_PARAMS",
    "x-data-schema": {
      type: "object",
      properties: {
        issues: { type: "array", items: { type: "object" } },
        offsets: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 2 },
      },
    },
  },
  { code: -32003, message: "FORBIDDEN" },
  { code: -32004, message: "NOT_FOUND" },
  {
    code: -32009,
    message: "CONFLICT",
    "x-data-schema": {
      type: "object",
      properties: {
        current: { type: ["object", "array", "null"] },
        version: { type: ["string", "null"], pattern: "^[a-f0-9]{64}$" },
      },
      required: ["current", "version"],
    },
  },
  {
    code: -32029,
    message: "RATE_LIMIT",
    "x-data-schema": { type: "object", properties: { retryAfterSeconds: { type: "integer" } } },
  },
  { code: -32052, message: "PROVIDER_UNAVAILABLE" },
];

const schemaOptions = { target: "draft-7" };
const methods = Object.entries(externalMethods).map(([name, schema]) => {
  const sample = examples[name];
  if (sample) {
    schema.parse(sample.params);
    externalResults[name].parse(sample.result);
  }
  const wire = z.toJSONSchema(schema, schemaOptions);
  const required = new Set(wire.required ?? []);
  if (wire.type !== "object" || !wire.properties) throw new Error(`Invalid wire method: ${name}`);
  const params = Object.entries(wire.properties).map(([field, property]) => ({
    name: field,
    required: required.has(field),
    schema: property,
  }));
  return {
    name,
    summary: `PaceNotes ${name}`,
    description: schema.description,
    paramStructure: "by-name",
    "x-requires-trip": requiresTrip(name),
    params,
    "x-params-schema": wire,
    result: { name: "result", schema: z.toJSONSchema(externalResults[name], schemaOptions) },
    errors,
    ...(sample
      ? {
          examples: [
            {
              name: `${name} example`,
              params: Object.entries(sample.params).map(([field, value]) => ({
                name: field,
                value,
              })),
              result: { name: "result", value: sample.result },
            },
          ],
        }
      : {}),
  };
});

const path = new URL("../openrpc.json", import.meta.url);
const document = `${JSON.stringify(
  {
    openrpc: "1.3.2",
    info: { title: "PaceNotes JSON-RPC", version: `${externalVersion}.0.0` },
    servers: [{ url: "/api/v1/rpc", name: "Version 1 HTTP JSON-RPC" }],
    "x-authorization":
      "With sign-in enabled, send Authorization: Bearer <access token or API key> for every request and X-PaceNotes-Trip-Id for trip methods. Without sign-in, send Authorization: Bearer <tripId> for trip methods. All active API keys and OAuth apps can read private reviews and photos, edit the wishlist and add restaurants through their owner's connected Gohan account.",
    methods,
    components: { schemas: { TripChange: z.toJSONSchema(tripChangeSchema, schemaOptions) } },
    "x-events": {
      sse: "/api/v1/events",
      websocket: "/api/v1/ws",
      method: "trip.changed",
      schema: "#/components/schemas/TripChange",
    },
  },
  null,
  2,
)}\n`;

if (process.argv.includes("--check")) {
  if ((await readFile(path, "utf8")) !== document) {
    throw new Error("OpenRPC contract is out of date");
  }
} else {
  await writeFile(path, document);
}
