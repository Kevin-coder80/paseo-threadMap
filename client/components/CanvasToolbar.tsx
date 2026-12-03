import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";

type Props = { theme: PluginWorkspacePanelProps["theme"]; zoom: number; onBack(): void; onReset(): void; onFit(): void; onLocate(): void; onArrange(): void; onRefresh(): void; refreshing: boolean };
export function CanvasToolbar(p: Props) {
  const [confirm, setConfirm] = useState(false), c = p.theme.colors;
  const button = (label: string, action: () => void, disabled = false) => <Pressable accessibilityRole="button" disabled={disabled} onPress={action} style={{ padding: 6 }}><Text style={{ color: disabled ? c.foregroundMuted : c.accent }}>{label}</Text></Pressable>;
  return <View style={{ backgroundColor: c.surface1, borderBottomWidth: 1, borderColor: c.border }}>
    <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap" }}>
      {button("← 返回聊天", p.onBack)}<Text style={{ color: c.foreground, padding: 6 }}>{Math.round(p.zoom * 100)}%</Text>{button("100%", p.onReset)}{button("适配视图", p.onFit)}{button("定位选中", p.onLocate)}
      {button("自动整理", () => setConfirm(true))}{button("刷新", p.onRefresh, p.refreshing)}
    </View>
    {confirm && <View style={{ padding: 8, borderTopWidth: 1, borderColor: c.border }}><Text style={{ color: c.statusWarning }}>仅整理当前可见会话和未折叠卡片；隐藏区域坐标不变。是否继续？</Text><View style={{ flexDirection: "row" }}>{button("确认整理", () => { setConfirm(false); p.onArrange(); })}{button("取消", () => setConfirm(false))}</View></View>}
  </View>;
}
