import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { browse, publish } from "./browser.server";
import { googleId, listingSchema, restaurantId } from "./model";
import {
  addGohanRestaurant,
  getGohanCatalog,
  getGohanRestaurant,
  matchGohanRestaurant,
  setGohanWanted,
} from "./service.server";

const userId = z.int();
export const getCatalog = createServerFn({ method: "POST" }).handler(() => browse(getGohanCatalog));
export const getRestaurant = createServerFn({ method: "POST" })
  .validator(z.strictObject({ id: restaurantId }))
  .handler(({ data }) => browse((access) => getGohanRestaurant(access, data.id)));
export const addRestaurant = createServerFn({ method: "POST" })
  .validator(listingSchema.extend({ userId }))
  .handler(({ data }) => publish(data.userId, (access) => addGohanRestaurant(access, data)));
export const matchRestaurant = createServerFn({ method: "POST" })
  .validator(z.strictObject({ id: restaurantId, placeId: googleId, userId }))
  .handler(({ data }) =>
    publish(data.userId, (access) => matchGohanRestaurant(access, data.id, data.placeId)),
  );
export const setWanted = createServerFn({ method: "POST" })
  .validator(z.strictObject({ id: restaurantId, wanted: z.boolean(), userId }))
  .handler(({ data }) =>
    publish(data.userId, (access) => setGohanWanted(access, data.id, data.wanted)),
  );
