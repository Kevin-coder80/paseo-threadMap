import type { PluginClientContext } from "@getpaseo/plugin/client";
import { ThreadMapPanel } from "./client/components/ThreadMapPanel";

export default function contribute(client: PluginClientContext) {
  const panel = client.addWorkspacePanel({ id: "threadmap", title: "脉络图", icon: "GitBranch", locations: ["workspace", "explorer"], Component: ThreadMapPanel });
  const command = client.addCommandCenterItem({ id: "open-threadmap", title: "打开脉络图", icon: "GitBranch", context: "workspace", onSelect({ openPanel }) { openPanel("threadmap"); } });
  return () => { command(); panel(); };
}
