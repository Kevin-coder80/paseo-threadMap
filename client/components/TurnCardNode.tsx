import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { useState } from "react";
import { DEFAULT_CARD_HEIGHT, DEFAULT_CARD_WIDTH } from "../../shared/layout";
import type { CardPosition, GraphEdge, TurnCard } from "../../shared/models";
import { fontMetricsForSize, type ThreadMapSettings } from "../../shared/settings";
import { webDataProps, webDragHandleStyle, webCardShadowStyle } from "../web";
import { CardMarkdown } from "./CardMarkdown";

type Props = { card: TurnCard; rootAgentId: string; position: CardPosition; cardSize?: { width: number; height: number }; fontSize?: ThreadMapSettings["fontSize"]; theme: PluginWorkspacePanelProps["theme"]; zoom: number; selected: boolean; highlighted: boolean; hasChildren: boolean; isCollapsed: boolean; hiddenCount: number; hasUpdates: boolean; hasPendingPermission: boolean; onOpenNative(): void; onArchive(): Promise<void>; branches: Extract<GraphEdge, { kind: "branch" }>[]; onOpenBranch(agentId: string): void; onCreateBranch(): void; onSelect(): void; onToggleCollapse(): void };
export function TurnCardNode({ card, rootAgentId, position, cardSize, fontSize = "md", theme, selected, highlighted, hasChildren, isCollapsed, hiddenCount, hasUpdates, hasPendingPermission, onOpenNative, onArchive, branches, onOpenBranch, onCreateBranch, onSelect, onToggleCollapse }: Props) {
  const c = theme.colors, [confirm, setConfirm] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [showBranches, setShowBranches] = useState(false);
  const width = cardSize?.width ?? DEFAULT_CARD_WIDTH, height = cardSize?.height ?? DEFAULT_CARD_HEIGHT;
  const metrics = fontMetricsForSize(fontSize);
  const elevated = selected || highlighted;
  const failed = card.turnStatus === "failed" || card.toolStatus === "failed";
  const replying = card.turnStatus === "streaming" || card.toolStatus === "running";
  const status = failed ? c.statusDanger : hasPendingPermission ? c.statusWarning : card.turnStatus === "streaming" || card.toolStatus === "running" ? c.accent : card.turnStatus === "completed" ? c.statusSuccess : c.foregroundMuted;
  const subtitle = card.agentId !== rootAgentId ? `分支 · 第 ${card.displayOrder + 1} 轮` : card.displayOrder ? `追问 · 第 ${card.displayOrder + 1} 轮` : "第 1 轮";
  const action = (label: string, fn: () => void, danger = false, disabled = false) => <Pressable accessibilityRole="button" disabled={disabled} onPress={fn} style={{ paddingVertical: 5, paddingHorizontal: 6, opacity: disabled ? 0.5 : 1 }}><Text numberOfLines={1} style={{ color: danger ? c.statusDanger : c.accent, fontSize: 12 }}>{label}</Text></Pressable>;
  async function archive() { if (busy) return; setBusy(true); setError(null); try { await onArchive(); setConfirm(false); } catch (e) { setError(e instanceof Error ? e.message : "归档失败，请重试"); } finally { setBusy(false); } }
  return <View {...webDataProps({ threadmapCard: card.cardId })} style={{ position: "absolute", left: position.x, top: position.y, width, height, backgroundColor: c.surface1, borderRadius: 12, borderWidth: elevated ? 2 : 1, borderColor: elevated ? c.accent : c.border, zIndex: highlighted ? 21 : selected ? 20 : 1, ...webCardShadowStyle(elevated, c.border) }}>
    <View {...webDataProps({ threadmapDragHandle: card.cardId })} style={{ height: 20, alignItems: "center", justifyContent: "center", ...webDragHandleStyle() }}><Text style={{ color: c.foregroundMuted, lineHeight: 18 }}>···</Text></View>
    <Pressable accessibilityRole="button" onPress={onSelect} style={{ paddingHorizontal: 12, flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: status, marginTop: 5 }} />
      <View style={{ flex: 1 }}><Text numberOfLines={1} style={{ color: c.foreground, fontWeight: "700", fontSize: metrics.titleFontSize }}>{card.userPreview || "（无文本）"}</Text><Text style={{ color: c.foregroundMuted, fontSize: 12, marginTop: 3 }}>{subtitle}</Text></View>
      <View style={{ borderRadius: 8, paddingHorizontal: 6, paddingVertical: 3, backgroundColor: c.surface0 }}><Text style={{ color: card.toolStatus === "failed" ? c.statusDanger : c.foregroundMuted, fontSize: 11 }}>工具 {card.toolCallCount}{card.toolCountPartial ? "+" : ""}</Text></View>
    </Pressable>
    <View style={{ flex: 1, flexDirection: "row" }}>
      <ScrollView nestedScrollEnabled {...webDataProps({ threadmapScroll: "true", threadmapSelectable: "true" })} style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, paddingLeft: 12, paddingRight: 6, paddingTop: 9, paddingBottom: 8 }}><Pressable accessibilityRole="button" onPress={onSelect} style={{ flex: 1 }}>{(!!card.assistantPreview || !replying) && <CardMarkdown text={(card.assistantPreview || "暂无回答").slice(0, 500)} theme={theme} fontSize={fontSize} />}{replying && <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 }}><ActivityIndicator size="small" color={c.accent} /><Text style={{ color: c.accent, fontSize: 12 }}>{!card.assistantPreview && card.toolStatus === "running" ? "正在调用工具…" : "正在回复…"}</Text></View>}{failed && <Text numberOfLines={1} style={{ color: c.statusDanger, fontSize: 12 }}>本轮或工具执行失败</Text>}{!!error && <Text numberOfLines={1} style={{ color: c.statusDanger, fontSize: 12 }}>{error}</Text>}</Pressable></ScrollView>
      <Pressable accessibilityRole="button" onPress={onSelect} style={{ width: 18 }} />
    </View>
    {branches.length > 0 && <View style={{ paddingHorizontal: 8 }}>{action(`已分叉 ${branches.length} →`, () => branches.length === 1 ? onOpenBranch(branches[0]!.toAgentId) : setShowBranches(!showBranches))}{showBranches && branches.map((edge, i) => <Pressable key={edge.edgeId} onPress={() => onOpenBranch(edge.toAgentId)}><Text numberOfLines={1} style={{ color: c.accent, fontSize: 11 }}>分支 {i + 1} · {edge.toAgentId}</Text></Pressable>)}</View>}
    <View style={{ borderTopWidth: 1, borderColor: c.border, flexDirection: "row", alignItems: "center", paddingHorizontal: 6 }}>
      {action("详情", onSelect)}{action(hasPendingPermission ? "去审批" : "原生", onOpenNative, hasPendingPermission)}
      {card.agentId !== rootAgentId && (confirm ? <>{action(busy ? "归档中…" : "确认归档", () => { void archive(); }, true, busy)}{action("取消", () => setConfirm(false), false, busy)}</> : action("归档", () => setConfirm(true)))}
      <Pressable accessibilityRole="button" onPress={onSelect} style={{ flex: 1, alignSelf: "stretch" }} />
    </View>
    <View style={{ position: "absolute", right: -15, top: height / 2 - 14, gap: 8, alignItems: "center" }}>
      {hasChildren && <Pressable accessibilityRole="button" accessibilityLabel={isCollapsed ? `展开，隐藏 ${hiddenCount} 张` : "折叠后续"} onPress={onToggleCollapse} style={{ minWidth: 28, height: 28, paddingHorizontal: 4, borderRadius: 14, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface1, alignItems: "center", justifyContent: "center" }}><Text style={{ color: hasUpdates ? c.statusWarning : c.accent, fontSize: 12 }}>{isCollapsed ? `+${hiddenCount}${hasUpdates ? "·" : ""}` : "−"}</Text></Pressable>}
      <Pressable accessibilityRole="button" accessibilityLabel="从此轮分叉" disabled={card.turnStatus !== "completed"} onPress={onCreateBranch} style={{ width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface1, alignItems: "center", justifyContent: "center", opacity: card.turnStatus === "completed" ? 1 : 0.4 }}>{hasChildren ? <Icon name="Split" size={14} color={c.accent} /> : <Text style={{ color: c.accent }}>+</Text>}</Pressable>
    </View>
  </View>;
}
