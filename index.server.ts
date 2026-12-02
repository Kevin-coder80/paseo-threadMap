import type { PluginServerContext } from "@getpaseo/plugin/server";
import { createGreeting } from "./server/greeting";
import { greetingRpc } from "./shared/greeting";
import { inspectTimeline } from "./server/stage0-timeline";
import { inspectTimelineRpc } from "./shared/stage0-timeline";
import { testBranch } from "./server/stage0-branch";
import { testBranchRpc } from "./shared/stage0-branch";
import { testStorage } from "./server/stage0-storage";
import { testStorageRpc } from "./shared/stage0-storage";

export default function contribute(server: PluginServerContext) {
  server.handle(greetingRpc, createGreeting);
  server.handle(inspectTimelineRpc, inspectTimeline);
  server.handle(testBranchRpc, testBranch);
  server.handle(testStorageRpc, testStorage);
  return () => {};
}
