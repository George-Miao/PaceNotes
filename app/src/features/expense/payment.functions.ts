import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { withLiveTrip } from "../../sync/hocuspocus";
import { readTripDocument } from "../collaboration/document";
import { requireWebEditor } from "../trip/web-access.server";
import { currencySchema, settlementSchema } from "./model";
import { preparePayment } from "./payment.server";

const { id, fromId, toId, amountMinor, currency, note } = settlementSchema.shape;
const receiptSchema = z.object({
  before: settlementSchema.nullable(),
  after: settlementSchema,
  proof: z.string().regex(/^[a-f0-9]{64}$/),
});
const requestSchema = z.object({
  tripId: z.string().regex(/^[A-Za-z0-9_-]{20,32}$/),
  tripCurrency: currencySchema,
  acknowledgeOverpayment: z.boolean(),
  action: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("save"),
      expected: settlementSchema.nullable(),
      payment: z.strictObject({ id, fromId, toId, amountMinor, currency, note }),
    }),
    z.object({ kind: z.enum(["undo", "redo"]), receipt: receiptSchema }),
  ]),
});

export type PaymentRequest = z.infer<typeof requestSchema>;
export type PaymentReceipt = z.infer<typeof receiptSchema>;
export type PaymentResult =
  | { status: "saved"; receipt: PaymentReceipt }
  | { status: "conflict" }
  | { status: "stale" }
  | { status: "overpayment"; outstanding: number };

export const changePayment = createServerFn({ method: "POST" })
  .validator(requestSchema)
  .handler(async ({ data }): Promise<PaymentResult> => {
    await requireWebEditor();
    return withLiveTrip(data.tripId, async (connection) => {
      if (!connection.document) throw new Error("Trip not found");
      const commit = await preparePayment(readTripDocument(connection.document), data);
      if (typeof commit !== "function") return commit;
      let result!: PaymentResult;
      await connection.transact((document) => {
        result = commit(document);
      });
      return result;
    });
  });
