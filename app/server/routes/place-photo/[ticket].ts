import { defineHandler } from "nitro";
import { getRouterParam } from "nitro/h3";
import { placePhotoRequest } from "../../../src/features/google/photo.server";

export default defineHandler((event) =>
  placePhotoRequest(event.req, getRouterParam(event, "ticket")),
);
