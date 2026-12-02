import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const testBranchRpc = defineRpc({
  name: "stage0.test-branch",
  input: z.object({ action: z.enum(["start", "status"]) }),
  output: z.object({ state: z.enum(["idle", "running", "finished"]), batchId: z.string().optional(), steps: z.array(z.object({ step: z.string(), ok: z.boolean(), durationMs: z.number(), errorCode: z.string().optional(), detail: z.string().optional() })) }),
});
