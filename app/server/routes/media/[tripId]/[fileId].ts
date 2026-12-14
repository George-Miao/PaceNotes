import { defineHandler } from "nitro";
import { getRouterParam } from "nitro/h3";
import { entryFileRequest } from "../../../../src/features/media/http.server";

export default defineHandler((event) =>
  entryFileRequest(event.req, getRouterParam(event, "tripId"), getRouterParam(event, "fileId")),
);
