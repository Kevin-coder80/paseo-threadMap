import type { PluginServerContext } from "@getpaseo/plugin/server";
import { getGraphRpc, loadOlderTurnsRpc, getTurnDetailRpc, saveLayoutRpc, recoverMetaRpc, sendFollowUpRpc, previewBranchRpc, createBranchRpc, recoverBranchRpc, watchWorkspaceSubscription } from "./shared/contracts";
import { threadMapSettings } from "./shared/settings";
import { getWorkspaceGraph, loadOlderTurns } from "./server/index-loader";
import { detailCache, getTurnDetail } from "./server/detail-loader";
import { fileL1MetaStore } from "./server/storage";
import { registerBranchContextHook } from "./server/branch-context-hook";
import { followUpService } from "./server/followup";
import { createBranch, previewBranch, recoverBranch } from "./server/branch-orchestrator";
import { SyncManager } from "./server/sync-manager";

export default function contribute(server: PluginServerContext) {
  server.registerSettings(threadMapSettings);
  registerBranchContextHook(server);
  const syncManager = new SyncManager();
  syncManager.attachHooks(server);
  server.handle(watchWorkspaceSubscription, (input, ctx) => { syncManager.subscribe(input, ctx); });
  server.handle(createBranchRpc, (input, ctx) => createBranch(input, ctx));
  server.handle(recoverBranchRpc, (input, ctx) => recoverBranch(input, ctx));
  server.handle(previewBranchRpc, (input, ctx) => previewBranch(input, ctx));
  server.handle(sendFollowUpRpc, (input, ctx) => followUpService.send(input, ctx));
  server.handle(getGraphRpc, (input, ctx) => getWorkspaceGraph(input, ctx));
  server.handle(loadOlderTurnsRpc, (input, ctx) => loadOlderTurns(input, ctx));
  server.handle(getTurnDetailRpc, (input, ctx) => getTurnDetail(input, ctx));
  server.handle(saveLayoutRpc, async (input, ctx) => {
    const hostId = (await ctx.paseo.hosts.list()).self.serverId;
    if (!hostId) throw new Error("Host unavailable");
    const workspace = await ctx.paseo.workspaces.ref(input.workspaceId).refresh();
    if (!workspace || workspace.id !== input.workspaceId) throw new Error("Workspace unavailable");
    return fileL1MetaStore.savePatch(hostId, input.workspaceId, input.expectedRevision, input.patch, input.agentId);
  });
  server.handle(recoverMetaRpc, async (input, ctx) => {
    const hostId = (await ctx.paseo.hosts.list()).self.serverId;
    if (!hostId) throw new Error("Host unavailable");
    const workspace = await ctx.paseo.workspaces.ref(input.workspaceId).refresh();
    if (!workspace || workspace.id !== input.workspaceId) throw new Error("Workspace unavailable");
    return input.action === "restore_backup" ? fileL1MetaStore.restoreLatestBackup(hostId, input.workspaceId, input.agentId) : fileL1MetaStore.resetMeta(hostId, input.workspaceId, input.agentId);
  });
  return async () => { await syncManager.dispose(); detailCache.clear(); };
}
