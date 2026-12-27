import { columnFormats } from "../canvas/column-format";
import { z } from "zod";

export const id = z
  .string()
  .regex(/^[a-zA-Z][\w.-]{0,95}$/)
  .refine((v) => !["constructor", "prototype", "__proto__"].includes(v));
const value = z.string().max(10000);
const options = z.array(value).min(1);
const optionMeta = z
  .array(
    z.strictObject({
      id: z.string().min(1).max(10008),
      tone: z.number().int().min(0).max(9),
    }),
  )
  .optional();
const key = z.string().trim().min(1).max(200);
export const propertyEdit = z.strictObject({
  noteId: id,
  propertyId: id,
  definition: z
    .discriminatedUnion("type", [
      z.strictObject({
        key,
        type: z.literal("text"),
        format: z.enum(columnFormats).optional(),
      }),
      z.strictObject({ key, type: z.literal("select"), options, optionMeta }),
      z.strictObject({ key, type: z.literal("multi"), options, optionMeta }),
    ])
    .optional(),
  value: z.union([value, z.array(value)]).optional(),
  remove: z.boolean().optional(),
});
export const collectionEdit = z.strictObject({
  noteId: id,
  blockId: id.optional(),
  allowShared: z.boolean().default(false),
  settings: z.strictObject({
    name: z.string().max(100).optional(),
    active: id,
    views: z
      .array(
        z.strictObject({
          id,
          name: z.string().max(100).optional(),
          layout: z.enum(["list", "table", "board"]),
          group: id.optional(),
          hidden: z.array(id).optional(),
          sort: z
            .strictObject({
              field: z.union([id, z.literal("$title")]),
              descending: z.boolean(),
            })
            .optional(),
          filter: z.strictObject({ field: id, value }).optional(),
        }),
      )
      .min(1)
      .max(100),
  }),
});
const position = z.enum(["front", "back", "forward", "backward"]);
const coordinates = { x: z.number(), y: z.number() };
const size = { width: z.number(), height: z.number().optional() };
const placement = z.strictObject({
  id,
  content: id,
  ...coordinates,
  ...size,
  locked: z.boolean().optional(),
  group: id.optional(),
});
const connector = z
  .record(z.string(), z.unknown())
  .describe(
    "Native connector with id, from, to, routing, style, startArrow, endArrow and label. See get_block_templates.",
  );
// Explicit subset of CanvasCommand. Never dispatch arbitrary UI commands from the wire.
export const boardEdit = z.strictObject({
  canvasBlockId: id.optional(),
  allowShared: z.boolean().default(false),
  commands: z
    .array(
      z.discriminatedUnion("type", [
        z.strictObject({ type: z.literal("place"), placement }),
        z.strictObject({
          type: z.literal("add_block"),
          block: z.record(z.string(), z.unknown()),
          placement,
        }),
        z.strictObject({ type: z.literal("move"), id, ...coordinates }),
        z.strictObject({ type: z.literal("resize"), id, ...size }),
        z.strictObject({
          type: z.literal("set_placement"),
          id,
          locked: z.boolean().optional(),
          group: id.nullable().optional(),
        }),
        z.strictObject({
          type: z.literal("duplicate_placement"),
          id,
          newId: id,
        }),
        z.strictObject({ type: z.literal("remove_placement"), id }),
        z.strictObject({ type: z.literal("reorder"), id, position }),
        z.strictObject({ type: z.literal("connect"), connector }),
        z.strictObject({ type: z.literal("update_connector"), connector }),
        z.strictObject({ type: z.literal("remove_connector"), id }),
        z.strictObject({ type: z.literal("reorder_connector"), id, position }),
      ]),
    )
    .min(1)
    .max(100),
});

const imageOperation = z.union([
  z.strictObject({ type: z.literal("rotate") }),
  z.strictObject({
    type: z.literal("resize"),
    maxEdge: z.number().int().min(1).max(32767),
  }),
  z.strictObject({ type: z.literal("compress") }),
  z.strictObject({
    type: z.literal("compress"),
    format: z.literal("png"),
    quality: z.enum(["smart", "lossless"]),
  }),
  z.strictObject({
    type: z.literal("compress"),
    format: z.enum(["jpeg", "webp"]),
    quality: z.enum(["high", "balanced"]),
  }),
]);
export type ImageOperation = z.infer<typeof imageOperation>;
export const imageEdit = z.strictObject({
  blockIds: z.array(id).min(1).max(100),
  operation: imageOperation,
  allowShared: z.boolean().default(false),
});
