import { createServerFn } from "@tanstack/react-start";
import { requireWebEditor } from "../trip/web-access.server";
import { type MotisRouteBatchResult, motisRouteBatchSchema } from "./model";
import { computeMotisRoutes } from "./motis.server";

export const readMotisRoutes = createServerFn({ method: "POST" })
  .validator(motisRouteBatchSchema)
  .handler(async ({ data }): Promise<MotisRouteBatchResult> => {
    await requireWebEditor();
    return computeMotisRoutes(data);
  });
