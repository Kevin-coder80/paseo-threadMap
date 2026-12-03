import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Markdown } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import type { TurnCard, ToolDetailItem, RichBlockSummary } from "../../shared/models";
import type { DraftStore } from "../state/draftStore";
import { FollowUpComposer } from "./FollowUpComposer";

type Detail = { userContent: string; assistantContent: string; tools: ToolDetailItem[]; richBlocks: RichBlockSummary[]; isPartial: boolean; unavailableReason?: string };
type Props = { workspaceId: string; targetAgentId: string; latestDisplayOrder: number; drafts: DraftStore; onAccepted(): void; onCreateBranch(): void; card: TurnCard; theme: PluginWorkspacePanelProps["theme"]; navigation: PluginWorkspacePanelProps["navigation"]; loading: boolean; error: unknown; detail?: Detail; retry(): void; close(): void };
export function DetailDrawer({ workspaceId, targetAgentId, latestDisplayOrder, drafts, onAccepted, onCreateBranch, card, theme, navigation, loading, error, detail, retry, close }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [openTools, setOpenTools] = useState<Record<number, boolean>>({});
  const c = theme.colors;
  const button = (label: string, action: () => void, disabled = false) => <Pressable accessibilityRole="button" disabled={disabled} onPress={action} style={{ paddingVertical: 8 }}><Text style={{ color: disabled ? c.foregroundMuted : c.accent }}>{label}</Text></Pressable>;
  return <View style={{ flex: 1, minWidth: 0, backgroundColor: c.surface0, borderColor: c.border, borderWidth: 1 }}>
    <View style={{ padding: 12, flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}><Text style={{ color: c.foreground, fontWeight: "600" }}>第 {card.displayOrder + 1} 轮详情</Text>{button("关闭", close)}</View>
    <ScrollView contentContainerStyle={{ padding: 12, gap: 12 }}>
      {button(card.turnStatus === "completed" ? "从此轮分叉" : "轮次未完成，暂不可分叉", onCreateBranch, card.turnStatus !== "completed")}
      {button(navigation ? "打开原生会话" : "当前宿主不支持打开原生会话", () => navigation?.openAgent({ agentId: card.agentId }), !navigation)}
      {loading && <Text style={{ color: c.foregroundMuted }}>正在加载详情…</Text>}
      {!!error && <View><Text style={{ color: c.statusDanger }}>详情加载失败：{error instanceof Error ? error.message : "源历史不可用"}</Text>{button("重试", retry)}</View>}
      {detail && <>
        {detail.isPartial && <View><Text style={{ color: c.statusWarning }}>内容不完整：{detail.unavailableReason || "源历史不可用"}</Text>{button("重试", retry)}</View>}
        <Text style={{ color: c.foreground, fontWeight: "600" }}>提问</Text><Markdown>{detail.userContent || ""}</Markdown>
        <Text style={{ color: c.foreground, fontWeight: "600" }}>回答</Text><Markdown>{detail.assistantContent || ""}</Markdown>
        {button(`${expanded ? "▾" : "▸"} 工具过程（${detail.tools.length}）`, () => setExpanded(!expanded))}
        {expanded && detail.tools.map((tool, i) => <View key={`${tool.callId ?? tool.name}-${i}`} style={{ padding: 8, borderColor: c.border, borderWidth: 1 }}>
          {button(`${openTools[i] ? "▾" : "▸"} ${tool.name} · ${tool.status}`, () => setOpenTools(v => ({ ...v, [i]: !v[i] })))}
          {openTools[i] && <View style={{ gap: 4 }}><Text style={{ color: c.foreground }}>名称：{tool.name}　状态：{tool.status}</Text><Text style={{ color: c.foregroundMuted }}>输入：{tool.inputSummary ?? "无"}</Text><Text style={{ color: c.foregroundMuted }}>输出：{tool.outputSummary ?? "无"}</Text>{tool.truncated && <Text style={{ color: c.statusWarning }}>已截断，请在原生会话查看完整输出</Text>}</View>}
        </View>)}
        {detail.richBlocks.length > 0 && <View style={{ gap: 6 }}><Text style={{ color: c.foreground, fontWeight: "600" }}>富内容（请在原生会话查看）</Text>{detail.richBlocks.map((block, i) => <Text key={i} style={{ color: c.foregroundMuted }}>{block.kind}：{block.summary}</Text>)}</View>}
      </>}
    </ScrollView>
    <FollowUpComposer workspaceId={workspaceId} agentId={targetAgentId} displayOrder={card.displayOrder} latestDisplayOrder={latestDisplayOrder} drafts={drafts} theme={theme} navigation={navigation} onAccepted={onAccepted} />
  </View>;
}
