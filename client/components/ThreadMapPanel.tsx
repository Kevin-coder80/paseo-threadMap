import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import type { TurnCard } from "../../shared/models";
import { useGraphData } from "../hooks/useGraphData";
import { DetailDrawer } from "./DetailDrawer";

export function ThreadMapPanel(props: PluginWorkspacePanelProps) {
  if (props.layout.platform !== "web") return <View style={{ flex: 1, padding: 20, backgroundColor: props.theme.colors.surface0 }}><Text style={{ color: props.theme.colors.foreground }}>脉络图当前仅支持桌面端查看，请在桌面端打开。</Text></View>;
  return <WorkspaceView key={JSON.stringify([props.host.id, props.workspaceId])} {...props} />;
}
function WorkspaceView({ host, workspaceId, theme, layout, navigation }: PluginWorkspacePanelProps) {
  const [selected, setSelected] = useState<TurnCard | null>(null);
  const data = useGraphData(host.id, workspaceId, selected);
  const c = theme.colors, graph = data.graph.data;
  const button = (label: string, action: () => void, disabled = false) => <Pressable accessibilityRole="button" disabled={disabled} onPress={action} style={{ padding: 8 }}><Text style={{ color: disabled ? c.foregroundMuted : c.accent }}>{label}</Text></Pressable>;
  return <View style={{ flex: 1, backgroundColor: c.surface0 }}>
    <View style={{ padding: 12, borderBottomWidth: 1, borderColor: c.border, flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
      <View style={{ flex: 1 }}><Text style={{ color: c.foreground, fontWeight: "600" }}>{data.name || "工作区"} · 脉络图</Text><Text style={{ color: c.foregroundMuted }}>{data.directory || ""}　{graph ? `${graph.sessions.filter(s => !s.isArchived).length} 个会话 · ${graph.cards.length} 张卡片 · 索引 ${graph.indexingProgress.status}（${graph.indexingProgress.completed}/${graph.indexingProgress.total}）` : ""}</Text></View>
      {button("刷新", () => { void data.graph.refetch(); }, data.graph.isFetching)}
    </View>
    <View style={{ flex: 1, flexDirection: layout.compact ? "column" : "row" }}>
      {(!layout.compact || !selected) && <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 12, gap: 12 }}>
        {data.graph.isPending && <Text style={{ color: c.foregroundMuted }}>正在加载脉络图…</Text>}
        {data.graph.isError && <View><Text style={{ color: c.statusDanger }}>加载失败：{data.graph.error instanceof Error ? data.graph.error.message : "请检查宿主连接"}</Text>{button("重试", () => { void data.graph.refetch(); })}</View>}
        {graph && graph.sessions.filter(s => !s.isArchived).length === 0 && <Text style={{ color: c.foregroundMuted }}>此工作区还没有未归档会话。</Text>}
        {graph?.sessions.filter(s => !s.isArchived).map(session => <View key={session.agentId} style={{ borderWidth: 1, borderColor: c.border, backgroundColor: c.surface1, padding: 12, gap: 8 }}>
          <Text style={{ color: c.foreground, fontWeight: "600" }}>{session.title || "未命名会话"} · {session.providerId} · {session.lifecycleStatus}</Text>
          {session.hasOlderHistory && (session.olderCursor ? button(data.loadingOlder[session.agentId] ? "正在加载…" : "加载更早历史", () => { void data.loadOlder(session); }, data.loadingOlder[session.agentId]) : <Text style={{ color: c.statusWarning }}>源历史缺失：无法取得更早历史的游标。</Text>)}
          {!!data.olderErrors[session.agentId] && <Text style={{ color: c.statusWarning }}>源历史不可用：{data.olderErrors[session.agentId]}，请重试。</Text>}
          {graph.cards.filter(card => card.agentId === session.agentId).sort((a, b) => a.seqStart - b.seqStart).map(card => <Pressable key={card.cardId} accessibilityRole="button" onPress={() => setSelected(card)} style={{ borderWidth: 1, borderColor: selected?.cardId === card.cardId ? c.accent : c.border, backgroundColor: c.surface0, padding: 10, gap: 4 }}>
            <Text style={{ color: c.foreground, fontWeight: "600" }}>第 {card.displayOrder + 1} 轮 · {card.modelId || "未知模型"}（{card.modelScope === "turn" ? "本轮模型" : card.modelScope === "session_current" ? "当前模型，历史可能不同" : "历史未记录"}）</Text>
            <Text numberOfLines={2} style={{ color: c.foreground }}>问：{card.userPreview || "（无文本）"}</Text><Text numberOfLines={2} style={{ color: c.foregroundMuted }}>答：{card.assistantPreview || "（暂无文本）"}</Text>
            <Text style={{ color: c.foregroundMuted }}>工具 {card.toolCallCount}{card.toolCountPartial ? "（统计不完整）" : ""} · {card.toolStatus} · {card.turnStatus}{card.hasRichContent ? " · 含富内容" : ""}{card.sourceKind !== "user" ? ` · 来源 ${card.sourceKind}` : ""}</Text>
          </Pressable>)}
          {!graph.cards.some(card => card.agentId === session.agentId) && <Text style={{ color: c.foregroundMuted }}>此会话暂无可显示轮次。</Text>}
        </View>)}
      </ScrollView>}
      {selected && <DetailDrawer key={selected.cardId} card={selected} theme={theme} navigation={navigation} loading={data.detail.isPending} error={data.detail.error} detail={data.detail.data} retry={() => { void data.detail.refetch(); }} close={() => setSelected(null)} />}
    </View>
  </View>;
}
