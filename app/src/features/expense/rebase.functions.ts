import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { withLiveTrip } from "../../sync/hocuspocus";
import { readTripDocument, validateTripSettings } from "../collaboration/document";
import { tripSettingsSchema } from "../trip/model";
import { requireWebEditor } from "../trip/web-access.server";
import { currencySchema } from "./model";
import { prepareCurrencyChange } from "./rebase.server";
import { financialFingerprint } from "./revision";

const inputSchema = z.object({
  tripId: z.string().regex(/^[A-Za-z0-9_-]{20,32}$/),
  currency: currencySchema,
  expected: z.string(),
  settings: tripSettingsSchema,
});

export const rebaseTripCurrency = createServerFn({ method: "POST" })
  .validator(inputSchema)
  .handler(async ({ data }) => {
    await requireWebEditor();
    return withLiveTrip(data.tripId, async (connection) => {
      const live = connection.document;
      if (!live) throw new Error("Trip not found");
      const before = readTripDocument(live);
      if (financialFingerprint(before) !== data.expected) throw new Error("Trip changed");
      validateTripSettings(live, data.settings);
      if (before.currency === data.currency) return { changed: false };
      const commit = await prepareCurrencyChange(before, data.currency, data.settings);
      await connection.transact((document) => {
        if (!commit(document, readTripDocument(document))) throw new Error("Trip changed");
      });
      return { changed: true };
    });
  });
