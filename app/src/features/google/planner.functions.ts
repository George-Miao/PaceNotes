import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { webAccess } from "../trip/web-access.server";
import { plannerPlaceRequest, plannerRouteRequest } from "./planner-model";

export const readPlannerPlaces = createServerFn({ method: "POST" })
  .validator(plannerPlaceRequest)
  .handler(async ({ data }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    const { tripPlaces } = await import("./planner.server");
    return tripPlaces(data, await webAccess());
  });

export const readPlannerRoutes = createServerFn({ method: "POST" })
  .validator(plannerRouteRequest)
  .handler(async ({ data }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    const { tripRoutes } = await import("./planner.server");
    return tripRoutes(data, await webAccess());
  });
