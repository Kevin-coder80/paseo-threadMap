import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const testStorageRpc = defineRpc({
  name: "stage0.test-storage",
  input: z.object({}),
  output: z.object({ batchId: z.string(), storage: z.boolean(), metadata: z.boolean(), cleanup: z.boolean(), error: z.boolean() }),
});
