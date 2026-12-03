import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { MetaHealth } from "../../shared/models";

type Props = { theme: PluginWorkspacePanelProps["theme"]; health: MetaHealth; saveError: string | null; hasPending: boolean; onRecover(action: "restore_backup" | "reset_meta"): void; onRefresh(): void; onRetry(): void };
export function MetaHealthBanner({ theme, health, saveError, hasPending, onRecover, onRefresh, onRetry }: Props) {
  const [closed, setClosed] = useState(false), [confirm, setConfirm] = useState(false), c = theme.colors;
  if (health === "ok" && !saveError) return null;
  if (closed) return <Pressable accessibilityRole="button" onPress={() => setClosed(false)} style={{ padding: 6 }}><Text style={{ color: c.statusWarning }}>元数据异常 · 显示提示</Text></Pressable>;
  const button = (label: string, action: () => void) => <Pressable accessibilityRole="button" onPress={action} style={{ padding: 6 }}><Text style={{ color: c.accent }}>{label}</Text></Pressable>;
  return <View style={{ padding: 8, backgroundColor: c.surface1, borderWidth: 1, borderColor: c.statusWarning }}>
    <Text style={{ color: c.statusWarning }}>原生会话正文仍在，但画布布局/分支来源元数据存在异常。{health !== "ok" ? "当前只读，暂停自动写入。" : "保存失败，修改保留在当前面板。"}</Text>
    {!!saveError && <Text style={{ color: c.statusDanger }}>{saveError}</Text>}
    <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{button("从备份恢复", () => onRecover("restore_backup"))}{button("仅只读查看（关闭本次提示）", () => setClosed(true))}{button("刷新同步", onRefresh)}{button("重试保存", onRetry)}{button("重置元数据", () => setConfirm(true))}</View>
    {confirm && <View><Text style={{ color: c.statusWarning }}>确认重置？现有布局、镜头和分支来源将被清空。{hasPending ? " 当前未保存的修改仍保留在本面板。" : ""}</Text><View style={{ flexDirection: "row" }}>{button("确认重置", () => { setConfirm(false); onRecover("reset_meta"); })}{button("取消", () => setConfirm(false))}</View></View>}
  </View>;
}
