import { z } from "zod";

export const maxFileBytes = 10 * 1024 * 1024;
export const maxAttachments = 20;
export const fileId = z.uuidv4();
export const fileName = z
  .string()
  .min(1)
  .max(255)
  .refine(
    (name) =>
      name === name.trim() &&
      name !== "." &&
      name !== ".." &&
      !/[\\/\p{Cc}\p{Bidi_Control}]/u.test(name),
  );
export const itemKey = z
  .string()
  .min(1)
  .max(64)
  .refine((value) => !value.includes("\0"));
export const tripKey = z.string().regex(/^[A-Za-z0-9_-]{20,32}$/);
const photo = { placeId: z.string().min(1).max(255), index: z.int().min(0).max(9) };
const attachment = z.object({ id: fileId, name: fileName });

export const entryMediaSchema = z.object({
  image: z
    .discriminatedUnion("kind", [
      z.object({ kind: z.literal("place"), ...photo }),
      z.object({ kind: z.literal("upload"), id: fileId }),
    ])
    .nullable(),
  attachments: z.array(attachment).max(maxAttachments),
});
export type EntryMedia = z.infer<typeof entryMediaSchema>;

// An upload is the only way to link a new object. Never take its ID from the client.
export const mediaEdit = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("select"), ...photo }),
  z.strictObject({ kind: z.literal("reset") }),
  z.strictObject({ kind: z.literal("delete"), id: fileId }),
]);
export type MediaAction =
  | z.infer<typeof mediaEdit>
  | { kind: "image"; id: string }
  | ({ kind: "attach" } & z.infer<typeof attachment>);
