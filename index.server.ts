import type { PluginServerContext } from "@getpaseo/plugin/server";
import { getGraphRpc, loadOlderTurnsRpc, getTurnDetailRpc } from "./shared/contracts";
import { getWorkspaceGraph, loadOlderTurns } from "./server/index-loader";
import { detailCache, getTurnDetail } from "./server/detail-loader";

export default function contribute(server: PluginServerContext) {
  server.handle(getGraphRpc, (input, ctx) => getWorkspaceGraph(input, ctx));
  server.handle(loadOlderTurnsRpc, (input, ctx) => loadOlderTurns(input, ctx));
  server.handle(getTurnDetailRpc, (input, ctx) => getTurnDetail(input, ctx));
  return () => { detailCache.clear(); };
}
