import { createHash } from "node:crypto";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";

type Input = { workspaceId: string; agentId: string; clientOperationId: string; prompt: string };
type Result = { status: "accepted" | "rejected_running" | "ambiguous"; turnId?: string };
type Entry = { fingerprint: string; expires: number; pending: boolean; result: Promise<Result> };

export class FollowUpService {
  private operations = new Map<string, Entry>();
  private readonly ttlMs: number;
  constructor(ttlMs = 5 * 60_000) { this.ttlMs = ttlMs; }
  send(input: Input, ctx: PluginHandlerContext): Promise<Result> {
    const now = Date.now();
    for (const [key, value] of this.operations) if (!value.pending && value.expires <= now) this.operations.delete(key);
    const key = input.clientOperationId;
    const fingerprint = createHash("sha256").update(JSON.stringify([input.workspaceId, input.agentId, input.prompt])).digest("hex");
    const existing = this.operations.get(key);
    if (existing) {
      if (existing.fingerprint !== fingerprint) return Promise.reject(new Error("操作标识已用于其他请求"));
      return existing.result;
    }
    const entry: Entry = { fingerprint, expires: 0, pending: true, result: Promise.resolve({ status: "ambiguous" }) };
    const result = this.perform(input, ctx);
    entry.result = result; this.operations.set(key, entry);
    void result.then(() => { entry.pending = false; entry.expires = Date.now() + this.ttlMs; }, () => { this.operations.delete(key); });
    return result;
  }
  private async perform(input: Input, ctx: PluginHandlerContext): Promise<Result> {
    const agent = ctx.paseo.agents.ref(input.agentId);
    const snapshot = await agent.refresh();
    if (!snapshot || snapshot.agent.id !== input.agentId || snapshot.agent.workspaceId !== input.workspaceId || snapshot.agent.archivedAt) throw new Error("目标会话不可用或不属于当前工作区");
    if (snapshot.agent.status === "running") return { status: "rejected_running" };
    try { await agent.send(input.prompt); return { status: "accepted" }; }
    catch { return { status: "ambiguous" }; }
  }
}
export const followUpService = new FollowUpService();
