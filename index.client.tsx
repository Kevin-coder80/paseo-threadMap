import type { PluginClientContext, PluginTimelineItemProps } from "@getpaseo/plugin/client";
import { Text, View } from "react-native";
import { INHERITED_CONTEXT_KIND, InheritedContextSchema } from "./shared/inherited-context";
import { ThreadMapPanel } from "./client/components/ThreadMapPanel";
import { registerComposerPills } from "./client/composerPills";

function InheritedContextNotice({ item, theme }: PluginTimelineItemProps<{ summary: string; includedTurns: number }>) {
  const c = theme.colors;
  return <View style={{ alignSelf: "flex-start", backgroundColor: c.surface1, borderColor: c.border, borderWidth: 1, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5 }}><Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{item.data.summary}</Text></View>;
}

export default function contribute(client: PluginClientContext) {
  const panel = client.addAgentPanel({ id: "threadmap", title: "脉络图", icon: "GitBranch", locations: ["workspace", "explorer"], Component: ThreadMapPanel });
  const command = client.addCommandCenterItem({ id: "open-threadmap", title: "打开脉络图", icon: "GitBranch", context: "agent", onSelect({ openPanel }) { openPanel("threadmap"); } });
  const pills = registerComposerPills(client);
  let timeline: (() => void) | undefined;
  try {
    timeline = client.addTimelineRenderer({ kind: INHERITED_CONTEXT_KIND, version: 1, schema: InheritedContextSchema, Component: InheritedContextNotice });
  } catch {
    timeline = undefined;
  }
  return () => { timeline?.(); pills(); command(); panel(); };
}
