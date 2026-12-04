import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Markdown } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import type { TurnCard, ToolDetailItem, RichBlockSummary } from "../../shared/models";
import type { DraftStore } from "../state/draftStore";
import { FollowUpComposer } from "./FollowUpComposer";
import { getActiveSelectionText, hasActiveTextSelection, observeTextSelection, preserveSelectionOnPress } from "../web";
import { formatQuote } from "../state/branchFlow";
import { releaseProtectedDetail, updateProtectedDetail } from "../state/liveSync";

type Detail = { userContent: string; assistantContent: string; tools: ToolDetailItem[]; richBlocks: RichBlockSummary[]; isPartial: boolean; unavailableReason?: string };
type Props = { workspaceId: string; targetAgentId: string; latestDisplayOrder: number; drafts: DraftStore; onAccepted(): void; onCreateBranch(): void; onQuoteBranch(text: string): void; card: TurnCard; theme: PluginWorkspacePanelProps["theme"]; navigation: PluginWorkspacePanelProps["navigation"]; loading: boolean; error: unknown; detail?: Detail; hasPendingPermission?: boolean; retry(): void; close(): void };
export function DetailDrawer({ workspaceId, targetAgentId, latestDisplayOrder, drafts, onAccepted, onCreateBranch, onQuoteBranch, card, theme, navigation, loading, error, detail: incomingDetail, hasPendingPermission, retry, close }: Props) {
  const container = useRef<View>(null), content = useRef<View>(null), selectionToolbar = useRef<View>(null);
  const [selectedText, setSelectedText] = useState("");
  const [protectedDetail, setProtectedDetail] = useState({ shown: incomingDetail, pending: undefined as Detail | undefined });
  useEffect(() => { setProtectedDetail(old => updateProtectedDetail(old, incomingDetail, hasActiveTextSelection(container))); }, [incomingDetail]);
  useEffect(() => observeTextSelection(container, active => { setSelectedText(getActiveSelectionText(content)); if (!active) setProtectedDetail(releaseProtectedDetail); }), []);
  useEffect(() => selectedText ? preserveSelectionOnPress(selectionToolbar) : undefined, [!!selectedText]);
  const detail = protectedDetail.shown;
  const [expanded, setExpanded] = useState(false);
  const [openTools, setOpenTools] = useState<Record<number, boolean>>({});
  const c = theme.colors;
  const button = (label: string, action: () => void, disabled = false) => <Pressable accessibilityRole="button" disabled={disabled} onPress={action} style={{ paddingVertical: 8 }}><Text style={{ color: disabled ? c.foregroundMuted : c.accent }}>{label}</Text></Pressable>;
  return <View ref={container} style={{ flex: 1, minWidth: 0, backgroundColor: c.surface0, borderColor: c.border, borderWidth: 1 }}>
    <View style={{ padding: 12, flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}><Text style={{ color: c.foreground, fontWeight: "600" }}>第 {card.displayOrder + 1} 轮详情</Text>{button("关闭", close)}</View>
    {!!selectedText && <View ref={selectionToolbar} style={{ paddingHorizontal: 12, flexDirection: "row", gap: 16 }}>{button("引用追问", () => { drafts.setFollowUpDraft(targetAgentId, formatQuote(selectedText) + drafts.getFollowUpDraft(targetAgentId)); setSelectedText(""); })}{button("划词建分支", () => { onQuoteBranch(selectedText); setSelectedText(""); }, card.turnStatus !== "completed")}</View>}
    <ScrollView contentContainerStyle={{ padding: 12, gap: 12 }}>
      <View ref={content} style={{ gap: 12 }}>
      {button(card.turnStatus === "completed" ? "从此轮分叉" : "轮次未完成，暂不可分叉", onCreateBranch, card.turnStatus !== "completed")}
      {button(navigation ? (hasPendingPermission ? "去原生审批" : "打开原生会话") : "当前宿主不支持打开原生会话", () => navigation?.openAgent({ agentId: card.agentId }), !navigation)}
      {loading && <Text style={{ color: c.foregroundMuted }}>正在加载详情…</Text>}
      {!!error && <View><Text style={{ color: c.statusDanger }}>详情加载失败：{error instanceof Error ? error.message : "源历史不可用"}</Text>{button("重试", retry)}</View>}
      {detail && <>
        {detail.isPartial && <View><Text style={{ color: c.statusWarning }}>内容不完整：{detail.unavailableReason || "源历史不可用"}</Text>{button("重试", retry)}</View>}
        {detail.richBlocks.filter(block => block.kind === "inherited_context").map((block, i) => <View key={i} style={{ backgroundColor: c.surface1, padding: 8, borderRadius: 6 }}><Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{block.summary}</Text></View>)}
        <Text style={{ color: c.foreground, fontWeight: "600" }}>提问</Text><Markdown>{detail.userContent || ""}</Markdown>
        <Text style={{ color: c.foreground, fontWeight: "600" }}>回答</Text><Markdown>{detail.assistantContent || ""}</Markdown>
        {button(`${expanded ? "▾" : "▸"} 工具过程（${detail.tools.length}）`, () => setExpanded(!expanded))}
        {expanded && detail.tools.map((tool, i) => <View key={`${tool.callId ?? tool.name}-${i}`} style={{ padding: 8, borderColor: c.border, borderWidth: 1 }}>
          {button(`${openTools[i] ? "▾" : "▸"} ${tool.name} · ${tool.status}`, () => setOpenTools(v => ({ ...v, [i]: !v[i] })))}
          {openTools[i] && <View style={{ gap: 4 }}><Text style={{ color: c.foreground }}>名称：{tool.name}　状态：{tool.status}</Text><Text style={{ color: c.foregroundMuted }}>输入：{tool.inputSummary ?? "无"}</Text><Text style={{ color: c.foregroundMuted }}>输出：{tool.outputSummary ?? "无"}</Text>{tool.truncated && <Text style={{ color: c.statusWarning }}>已截断，请在原生会话查看完整输出</Text>}</View>}
        </View>)}
        {detail.richBlocks.some(block => block.kind !== "inherited_context") && <View style={{ gap: 6 }}><Text style={{ color: c.foreground, fontWeight: "600" }}>富内容（请在原生会话查看）</Text>{detail.richBlocks.filter(block => block.kind !== "inherited_context").map((block, i) => <Text key={i} style={{ color: c.foregroundMuted }}>{block.kind}：{block.summary}</Text>)}</View>}
      </>}
      </View>
    </ScrollView>
    <FollowUpComposer workspaceId={workspaceId} agentId={targetAgentId} displayOrder={card.displayOrder} latestDisplayOrder={latestDisplayOrder} drafts={drafts} theme={theme} navigation={navigation} onAccepted={onAccepted} />
  </View>;
}
