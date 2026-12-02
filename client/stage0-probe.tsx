import { usePaseo, type PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Markdown } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, Text, View } from "react-native";
import { mountStage0Probe, type ProbeStatus } from "./web";

const markdownSample = [
  "## 普通 Markdown\n\n**粗体**、列表与 [安全链接](https://paseo.sh)。",
  "- 第一项\n- 第二项",
  "<" + "script>alert(1)</" + "script>",
  "<" + "img src=x onerror=alert(1)>",
  "[bad](javascript:alert(1))",
].join("\n\n");

export function Stage0Probe({ theme, layout, navigation }: PluginWorkspacePanelProps) {
  const paseo = usePaseo();
  const [navigationStatus, setNavigationStatus] = useState("");
  const host = useRef<View>(null);
  const [status, setStatus] = useState<ProbeStatus>({ ref: false, scale: 1, x: 0, y: 0, composing: false });

  useEffect(() => {
    if (Platform.OS !== "web") return;
    return mountStage0Probe(host.current, setStatus, {
      background: theme.colors.surface0,
      foreground: theme.colors.foreground,
      border: theme.colors.border,
      accent: theme.colors.accent ?? theme.colors.foreground,
    });
  }, [theme]);

  if (Platform.OS !== "web") {
    return <View style={{ padding: 16, backgroundColor: theme.colors.surface0 }}><Text style={{ color: theme.colors.foreground }}>此阶段 0 探针仅支持桌面 Web 运行环境。</Text></View>;
  }

  return (
    <ScrollView style={{ flex: 1, backgroundColor: theme.colors.surface0 }} contentContainerStyle={{ padding: layout.compact ? 16 : 24, gap: 12 }}>
      <Text style={{ color: theme.colors.foreground }}>DOM / SVG 探针：在画布滚轮缩放、拖拽平移；在输入框使用中文输入法。</Text>
      <Text style={{ color: theme.colors.foreground }}>
        ref：{status.ref ? "已获取" : "未获取"}　缩放：{Math.round(status.scale * 100)}%　平移：({Math.round(status.x)}, {Math.round(status.y)})　IME：{status.composing ? "组词中" : "未组词"}
      </Text>
      <View ref={host} style={{ height: 260, width: "100%" }} />
      <Text style={{ color: theme.colors.foreground }}>宿主 Markdown 安全样例（请勿主动点击可疑链接）</Text>
      <Markdown>{markdownSample}</Markdown>
      <Pressable accessibilityRole="button" disabled={!navigation} onPress={async () => {
        try {
          const result = await paseo.agents.list({ page: { limit: 5 } });
          const agentId = result.entries.find(({ agent }) => !agent.archivedAt)?.agent.id;
          if (!agentId) { setNavigationStatus("未找到未归档会话。"); return; }
          navigation?.openAgent({ agentId });
          setNavigationStatus("已发出打开会话请求，请确认桌面实际表现。");
        } catch { setNavigationStatus("无法读取会话列表，请检查宿主连接。"); }
      }}><Text style={{ color: theme.colors.accent ?? theme.colors.foreground }}>测试打开首个活跃会话</Text></Pressable>
      <Text style={{ color: theme.colors.foregroundMuted }}>{navigation ? navigationStatus : "当前宿主不提供会话导航。"}</Text>
    </ScrollView>
  );
}
