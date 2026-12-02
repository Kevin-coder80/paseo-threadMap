import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

const page = z.object({
  count: z.number(), types: z.array(z.string()), entryKeys: z.array(z.string()),
  itemKeys: z.array(z.string()), hasTurnId: z.number(), hasCallId: z.number(),
  hasEntryModel: z.number(), hasItemModel: z.number(), hasOlder: z.boolean(), hasNewer: z.boolean(),
  startCursor: z.boolean(), endCursor: z.boolean(), reset: z.boolean(), staleCursor: z.boolean(), gap: z.boolean(),
});
export const inspectTimelineRpc = defineRpc({
  name: "stage0.inspect-timeline",
  input: z.object({}),
  output: z.object({ providers: z.array(z.object({
    provider: z.enum(["pi", "antigravity"]), result: z.enum(["ok", "not_found", "error"]),
    actualProvider: z.enum(["pi", "antigravity", "better-paseo-antigravity"]).optional(),
    tail: page.optional(), before: page.optional(), wholeTurnsAccepted: z.boolean().optional(),
    repeatStable: z.boolean().optional(), subscriptionReady: z.boolean().optional(),
  })) }),
});
