import type { PluginClientContext, PluginTimelineItemProps } from "@getpaseo/plugin/client";
import { Text, View } from "react-native";
import { INHERITED_CONTEXT_KIND, InheritedContextSchema } from "./shared/inherited-context";
import { THREADMAP_ICON } from "./shared/icon";
import { ThreadMapPanel } from "./client/components/ThreadMapPanel";
import { SettingsScreen } from "./client/components/SettingsScreen";
import { registerComposerPills } from "./client/composerPills";
import { bindSettingsOpener } from "./client/state/settingsOpener";
import { setActiveThreadMapAgent } from "./client/state/activeAgentStore";
import { threadMapMessages } from "./client/i18n";

function InheritedContextNotice({ item, theme }: PluginTimelineItemProps<{ summary: string; includedTurns: number }>) {
  const c = theme.colors;
  return <View style={{ alignSelf: "flex-start", backgroundColor: c.surface1, borderColor: c.border, borderWidth: 1, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5 }}><Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{item.data.summary}</Text></View>;
}

export default function contribute(client: PluginClientContext) {
  const panelTitle = threadMapMessages.message("panelTitle");
  const openCommandTitle = threadMapMessages.message("openCommandTitle");
  const settingsScreen = client.addSettingsScreen({ id: "threadmap-settings", title: panelTitle, icon: THREADMAP_ICON, Component: SettingsScreen });
  bindSettingsOpener(() => client.openSettings("threadmap-settings"));
  const panel = client.addWorkspacePanel({ id: "threadmap", title: panelTitle, icon: THREADMAP_ICON, locations: ["workspace", "explorer"], Component: ThreadMapPanel });
  const command = client.addCommandCenterItem({ id: "open-threadmap", title: openCommandTitle, icon: THREADMAP_ICON, context: "agent", onSelect({ workspace, agent, openPanel }) { setActiveThreadMapAgent(workspace.id, agent.id); openPanel("threadmap"); } });
  const pills = registerComposerPills(client, panelTitle);
  let timeline: (() => void) | undefined;
  try {
    timeline = client.addTimelineRenderer({ kind: INHERITED_CONTEXT_KIND, version: 1, schema: InheritedContextSchema, Component: InheritedContextNotice });
  } catch {
    timeline = undefined;
  }
  return () => { bindSettingsOpener(null); timeline?.(); pills(); command(); panel(); settingsScreen(); };
}
