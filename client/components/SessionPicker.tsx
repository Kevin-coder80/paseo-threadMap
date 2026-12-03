import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import type { SessionGroup, TurnCard } from "../../shared/models";

type Props = { theme: PluginWorkspacePanelProps["theme"]; sessions: SessionGroup[]; cards: TurnCard[]; locate(id: string): void; focus(id: string): void };
export function SessionPicker({ theme, sessions, cards, locate, focus }: Props) {
  const [open, setOpen] = useState(false), c = theme.colors;
  return <View style={{ backgroundColor: c.surface1, borderColor: c.border, borderWidth: 1 }}>
    <Pressable accessibilityRole="button" onPress={() => setOpen(!open)} style={{ padding: 8 }}><Text style={{ color: c.accent }}>{open ? "收起会话" : `选择会话（${sessions.filter(s => !s.isArchived).length}）`}</Text></Pressable>
    {open && <ScrollView style={{ maxHeight: 220 }}>
      {sessions.filter(s => !s.isArchived).map(s => <View key={s.agentId} style={{ padding: 8, borderTopWidth: 1, borderColor: c.border, flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <Text style={{ color: c.foreground, flex: 1 }}>{s.title || "未命名会话"} · {cards.filter(card => card.agentId === s.agentId).length} 轮 · {s.lifecycleStatus}</Text>
        <Pressable accessibilityRole="button" onPress={() => { locate(s.agentId); setOpen(false); }}><Text style={{ color: c.accent }}>定位</Text></Pressable>
        <Pressable accessibilityRole="button" onPress={() => { focus(s.agentId); setOpen(false); }}><Text style={{ color: c.accent }}>聚焦此会话</Text></Pressable>
      </View>)}
    </ScrollView>}
  </View>;
}
