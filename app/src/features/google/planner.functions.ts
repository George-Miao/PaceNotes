import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { webAccess } from "../trip/web-access.server";
import { tripPlaces, tripRoutes } from "./planner.server";
import { plannerPlaceRequest, plannerRouteRequest } from "./planner-model";

export const readPlannerPlaces = createServerFn({ method: "POST" })
  .validator(plannerPlaceRequest)
  .handler(async ({ data }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    return tripPlaces(data, await webAccess());
  });

export const readPlannerRoutes = createServerFn({ method: "POST" })
  .validator(plannerRouteRequest)
  .handler(async ({ data }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    return tripRoutes(data, await webAccess());
  });
