import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Pressable, Text, View } from "react-native";
import { useState } from "react";
import { DEFAULT_CARD_HEIGHT, DEFAULT_CARD_WIDTH } from "../../shared/layout";
import type { CardPosition, GraphEdge, TurnCard } from "../../shared/models";
import { webDataProps, webDragHandleStyle, webElevatedStyle } from "../web";

type Props = { card: TurnCard; position: CardPosition; theme: PluginWorkspacePanelProps["theme"]; zoom: number; selected: boolean; highlighted: boolean; isCollapsed: boolean; hiddenCount: number; branches: Extract<GraphEdge, { kind: "branch" }>[]; onOpenBranch(agentId: string): void; onCreateBranch(): void; onSelect(): void; onToggleCollapse(): void };
export function TurnCardNode({ card, position, theme, zoom, selected, highlighted, isCollapsed, hiddenCount, branches, onOpenBranch, onCreateBranch, onSelect, onToggleCollapse }: Props) {
  const c = theme.colors;
  const [showBranches, setShowBranches] = useState(false);
  const elevated = selected || highlighted;
  return <View {...webDataProps({ threadmapCard: card.cardId })} style={{ position: "absolute", left: position.x, top: position.y, width: DEFAULT_CARD_WIDTH, height: DEFAULT_CARD_HEIGHT, backgroundColor: c.surface1, borderWidth: elevated ? 2 : 1, borderColor: elevated ? c.accent : c.border, zIndex: highlighted ? 21 : selected ? 20 : 1, ...webElevatedStyle(elevated, c.accent) }}>
    <View {...webDataProps({ threadmapDragHandle: card.cardId })} style={{ paddingHorizontal: 8, paddingVertical: 4, backgroundColor: c.surface0, flexDirection: "row", alignItems: "center", justifyContent: "space-between", ...webDragHandleStyle() }}>
      <Text style={{ color: c.foreground, fontWeight: "600" }}>⋮⋮ 第 {card.displayOrder + 1} 轮 · 工具 {card.toolCallCount}{card.toolCountPartial ? "+" : ""}</Text>
      <Pressable accessibilityRole="button" onPress={onToggleCollapse} style={{ padding: 4 }}><Text style={{ color: c.accent }}>{isCollapsed ? `展开 ${hiddenCount}` : "折叠"}</Text></Pressable>
    </View>
    <Pressable accessibilityRole="button" disabled={card.turnStatus !== "completed"} onPress={onCreateBranch} style={{ paddingHorizontal: 8 }}><Text numberOfLines={1} style={{ color: card.turnStatus === "completed" ? c.accent : c.foregroundMuted }}>{card.turnStatus === "completed" ? "从此轮分叉" : "轮次未完成，暂不可分叉"}</Text></Pressable>
    {branches.length > 0 && <View style={{ paddingHorizontal: 8 }}><Pressable accessibilityRole="button" onPress={() => branches.length === 1 ? onOpenBranch(branches[0].toAgentId) : setShowBranches(!showBranches)}><Text style={{ color: c.accent }}>已分叉 {branches.length} →</Text></Pressable>{showBranches && branches.map((edge, index) => <Pressable key={edge.edgeId} accessibilityRole="button" onPress={() => onOpenBranch(edge.toAgentId)}><Text numberOfLines={1} style={{ color: c.accent }}>分支 {index + 1} · {edge.toAgentId}</Text></Pressable>)}</View>}
    <Pressable accessibilityRole="button" onPress={onSelect} style={{ flex: 1, paddingHorizontal: 8, paddingVertical: 4 }}>
      <View {...webDataProps({ threadmapSelectable: "true" })}>
        {zoom >= 0.45 && <><Text numberOfLines={2} style={{ color: c.foreground }}>问：{card.userPreview || "（无文本）"}</Text><Text numberOfLines={2} style={{ color: c.foregroundMuted }}>答：{card.assistantPreview || "（暂无文本）"}</Text></>}
        <Text numberOfLines={1} style={{ color: card.turnStatus === "failed" || card.toolStatus === "failed" ? c.statusDanger : c.foregroundMuted }}>{card.turnStatus === "streaming" ? "运行中" : card.turnStatus === "failed" ? "失败" : card.turnStatus === "canceled" ? "已取消" : card.turnStatus === "interrupted" ? "已中断" : "已完成"}{card.toolStatus === "running" ? " · 工具运行中" : card.toolStatus === "failed" ? " · 工具失败" : ""}{card.hasRichContent ? " · 富内容" : ""}</Text>
      </View>
    </Pressable>
  </View>;
}
