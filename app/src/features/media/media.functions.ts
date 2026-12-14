import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireWebEditor } from "../trip/web-access.server";
import { editEntryMedia } from "./entries.server";
import { itemKey, mediaEdit, tripKey } from "./model";

export const updateEntryMedia = createServerFn({ method: "POST" })
  .validator(z.strictObject({ tripId: tripKey, itemId: itemKey, edit: mediaEdit }))
  .handler(async ({ data }) => {
    await requireWebEditor();
    try {
      return { saved: (await editEntryMedia(data.tripId, data.itemId, data.edit)) === "saved" };
    } catch {
      // Do not expose a private file path or an object storage error to the browser.
      return { saved: false };
    }
  });
