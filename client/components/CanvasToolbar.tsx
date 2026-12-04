import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";

type StatusBadge = { label: string; warn?: boolean; onPress?: () => void };
type Props = { theme: PluginWorkspacePanelProps["theme"]; zoom: number; onBack(): void; onReset(): void; onZoom(delta: number): void; onLocate(): void; onArrange(): void; onRefresh(): void; onSettings?(): void; refreshing: boolean; summaryText?: string; statusBadge?: StatusBadge };
export function CanvasToolbar(p: Props) {
  const c = p.theme.colors, [hovered, setHovered] = useState<string | null>(null);
  const button = (label: string, action: () => void, disabled = false) => <Pressable accessibilityRole="button" disabled={disabled} onPress={action} onHoverIn={() => setHovered(label)} onHoverOut={() => setHovered(null)} style={({ pressed }) => ({ paddingHorizontal: 9, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: c.border, backgroundColor: hovered === label || pressed ? c.surface0 : c.surface1, opacity: disabled ? 0.5 : 1 })}><Text style={{ color: disabled ? c.foregroundMuted : c.foreground }}>{label}</Text></Pressable>;
  return <View style={{ backgroundColor: c.surface1, borderBottomWidth: 1, borderColor: c.border, padding: 6, flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
    {button("← 返回聊天", p.onBack)}{button("整理", p.onArrange)}{button("定位", p.onLocate)}
    {button("−", () => p.onZoom(-0.1), p.zoom <= 0.2)}{button(`${Math.round(p.zoom * 100)}%`, p.onReset)}{button("+", () => p.onZoom(0.1), p.zoom >= 2)}
    {button(p.refreshing ? "刷新中…" : "刷新", p.onRefresh, p.refreshing)}
    {p.onSettings && button("设置", p.onSettings)}
    {!!p.summaryText && <Text style={{ color: c.foregroundMuted, fontSize: 12, marginLeft: 6 }}>{p.summaryText}</Text>}
    {p.statusBadge && (p.statusBadge.onPress
      ? <Pressable accessibilityRole="button" onPress={p.statusBadge.onPress} style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, borderWidth: 1, borderColor: p.statusBadge.warn ? c.statusWarning : c.border, backgroundColor: c.surface0 }}><Text style={{ color: p.statusBadge.warn ? c.statusWarning : c.foregroundMuted, fontSize: 12 }}>{p.statusBadge.label}</Text></Pressable>
      : <Text style={{ color: p.statusBadge.warn ? c.statusWarning : c.foregroundMuted, fontSize: 12 }}>{p.statusBadge.label}</Text>)}
  </View>;
}
