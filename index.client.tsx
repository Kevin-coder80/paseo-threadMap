import type { PluginClientContext } from "@getpaseo/plugin/client";
import { ThreadMapPanel } from "./client/components/ThreadMapPanel";
import { registerComposerPills } from "./client/composerPills";

export default function contribute(client: PluginClientContext) {
  const panel = client.addAgentPanel({ id: "threadmap", title: "脉络图", icon: "GitBranch", locations: ["workspace", "explorer"], Component: ThreadMapPanel });
  const command = client.addCommandCenterItem({ id: "open-threadmap", title: "打开脉络图", icon: "GitBranch", context: "agent", onSelect({ openPanel }) { openPanel("threadmap"); } });
  const pills = registerComposerPills(client);
  return () => { pills(); command(); panel(); };
}
