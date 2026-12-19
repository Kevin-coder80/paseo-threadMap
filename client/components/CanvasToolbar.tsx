import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useThreadMapT } from "../i18n";

export type ToolbarSessionItem = { id: string; title: string; status?: string };
type StatusBadge = { label: string; warn?: boolean; onPress?: () => void };
type Props = {
  theme: PluginWorkspacePanelProps["theme"];
  zoom: number;
  onBack(): void;
  onReset(): void;
  onZoom(delta: number): void;
  onLocate(): void;
  onArrange(): void;
  onRefresh(): void;
  onSettings?(): void;
  refreshing: boolean;
  activeSessionTitle?: string;
  cardCount?: number;
  sessions?: readonly ToolbarSessionItem[];
  activeAgentId?: string;
  onSelectSession?(agentId: string): void;
  statusBadge?: StatusBadge;
};

export function CanvasToolbar(p: Props) {
  const { t } = useThreadMapT();
  const c = p.theme.colors;
  const [hovered, setHovered] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const button = (label: string, action: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={action}
      onHoverIn={() => setHovered(label)}
      onHoverOut={() => setHovered(null)}
      style={({ pressed }) => ({
        paddingHorizontal: 9,
        paddingVertical: 6,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: c.border,
        backgroundColor: hovered === label || pressed ? c.surface0 : c.surface1,
        opacity: disabled ? 0.5 : 1,
      })}
    >
      <Text style={{ color: disabled ? c.foregroundMuted : c.foreground }}>{label}</Text>
    </Pressable>
  );

  const sessions = p.sessions ?? [];
  const canSwitch = sessions.length > 1 && !!p.onSelectSession;
  const titleText = p.activeSessionTitle?.trim() || t("currentSession");
  const countSuffix = typeof p.cardCount === "number" ? t("cardCountSuffix", { count: p.cardCount }) : "";

  return (
    <View style={{ backgroundColor: c.surface1, borderBottomWidth: 1, borderColor: c.border, zIndex: 40 }}>
      <View style={{ padding: 6, flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
        {button(t("backToChat"), p.onBack)}
        {button(t("arrange"), p.onArrange)}
        {button(t("locate"), p.onLocate)}
        {button("−", () => p.onZoom(-0.1), p.zoom <= 0.2)}
        {button(`${Math.round(p.zoom * 100)}%`, p.onReset)}
        {button("+", () => p.onZoom(0.1), p.zoom >= 2)}
        {button(p.refreshing ? t("refreshing") : t("refresh"), p.onRefresh, p.refreshing)}
        {p.onSettings && button(t("settings"), p.onSettings)}
        <Pressable
          accessibilityRole="button"
          disabled={!canSwitch}
          onPress={() => setMenuOpen(v => !v)}
          onHoverIn={() => setHovered("__session__")}
          onHoverOut={() => setHovered(null)}
          style={{
            marginLeft: 4,
            maxWidth: 340,
            paddingHorizontal: 10,
            paddingVertical: 5,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: menuOpen ? c.accent : c.border,
            backgroundColor: hovered === "__session__" || menuOpen ? c.surface0 : c.surface1,
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
          }}
        >
          <Text numberOfLines={1} ellipsizeMode="tail" style={{ flexShrink: 1, minWidth: 0, maxWidth: 210, color: c.foreground, fontSize: 12.5, fontWeight: "600" }}>
            {titleText}
          </Text>
          {!!countSuffix && <Text numberOfLines={1} style={{ flexShrink: 0, color: c.foregroundMuted, fontSize: 12 }}>{countSuffix}</Text>}
          {canSwitch && <Text numberOfLines={1} style={{ flexShrink: 0, color: c.foregroundMuted, fontSize: 11 }}>{menuOpen ? "▴" : "▾"}</Text>}
        </Pressable>
        {p.statusBadge && (p.statusBadge.onPress
          ? <Pressable accessibilityRole="button" onPress={p.statusBadge.onPress} style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, borderWidth: 1, borderColor: p.statusBadge.warn ? c.statusWarning : c.border, backgroundColor: c.surface0 }}><Text style={{ color: p.statusBadge.warn ? c.statusWarning : c.foregroundMuted, fontSize: 12 }}>{p.statusBadge.label}</Text></Pressable>
          : <Text style={{ color: p.statusBadge.warn ? c.statusWarning : c.foregroundMuted, fontSize: 12 }}>{p.statusBadge.label}</Text>)}
      </View>
      {menuOpen && canSwitch && (
        <View style={{ borderTopWidth: 1, borderColor: c.border, backgroundColor: c.surface0, paddingHorizontal: 10, paddingVertical: 8 }}>
          <ScrollView style={{ maxHeight: 220 }} contentContainerStyle={{ gap: 4 }}>
            {sessions.map(item => {
              const active = item.id === p.activeAgentId;
              return (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  onPress={() => { setMenuOpen(false); p.onSelectSession?.(item.id); }}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 7,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: active ? c.accent : c.border,
                    backgroundColor: c.surface1,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <Text numberOfLines={1} style={{ flex: 1, color: active ? c.accent : c.foreground, fontSize: 12.5, fontWeight: active ? "700" : "500" }}>
                    {active ? "✓ " : ""}{item.title || t("untitledSession")}
                  </Text>
                  {item.status === "running" && <Text style={{ color: c.accent, fontSize: 11 }}>{t("running")}</Text>}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      )}
    </View>
  );
}
