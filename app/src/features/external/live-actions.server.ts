import type * as Y from "yjs";
import type { z } from "zod";
import type { LiveConnection } from "../../sync/hocuspocus";
import { readTripDocument } from "../collaboration/document";
import type { TripSnapshot } from "../trip/model";
import type { ExternalMethod, externalMethods, GohanMethod } from "./contract";

export type Input<M extends ExternalMethod> = z.output<(typeof externalMethods)[M]>;
export type LiveMethod = Exclude<ExternalMethod, "place.search" | "trip.create" | GohanMethod>;

type LiveTrip = {
  connection: LiveConnection;
  live: Y.Doc;
  tripId: string;
};

export type LiveActions = {
  [M in LiveMethod]: (input: Input<M>, trip: LiveTrip) => Promise<unknown>;
};

export async function apply<T>(
  connection: LiveConnection,
  action: (doc: Y.Doc, snapshot: TripSnapshot) => T,
): Promise<T> {
  let result!: T;
  await connection.transact((doc) => {
    result = action(doc, readTripDocument(doc));
  });
  return result;
}
