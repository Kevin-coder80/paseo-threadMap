import type { PluginServerContext } from "@getpaseo/plugin/server";
import { branchContextStore } from "./storage.js";

export function registerBranchContextHook(server: Pick<PluginServerContext, "addHook">, store: Pick<typeof branchContextStore, "get"> = branchContextStore) {
  return server.addHook("agent.open.before", async ({ request }, ctx) => {
    const operationId = request.labels?.["threadmap-op-id"];
    if (!operationId) return;
    const hostId = (await ctx.paseo.hosts.list()).self.serverId;
    if (!hostId) throw new Error("宿主不可用，无法加载分支上下文");
    const context = await store.get(hostId, operationId);
    if (!context) return;
    return { ...request, appendSystemPrompt: [...(request.appendSystemPrompt ?? []), context] };
  });
}
