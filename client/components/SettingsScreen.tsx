import { type PluginSurfaceProps, useSettings } from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import {
  DEFAULT_QUICK_WORDS,
  DEFAULT_THREADMAP_SETTINGS,
  fontMetricsForSize,
  threadMapSettings,
  type ThreadMapSettings,
} from "../../shared/settings";

const FONT_OPTIONS: Array<{ value: ThreadMapSettings["fontSize"]; label: string; hint: string }> = [
  { value: "sm", label: "小", hint: "12px" },
  { value: "md", label: "标准", hint: "13px" },
  { value: "lg", label: "大", hint: "14.5px" },
  { value: "xl", label: "特大", hint: "16px" },
];

const CARD_SIZE_OPTIONS: Array<{ value: ThreadMapSettings["cardSize"]; label: string; hint: string }> = [
  { value: "compact", label: "紧凑", hint: "280×210" },
  { value: "standard", label: "标准", hint: "320×240" },
  { value: "large", label: "宽大", hint: "380×280" },
];

const WHEEL_OPTIONS: Array<{ value: ThreadMapSettings["wheelZoomMode"]; label: string; hint: string }> = [
  { value: "modifier", label: "⌘/Ctrl + 滚轮缩放", hint: "防误触（默认）" },
  { value: "direct", label: "直接滚轮缩放", hint: "白板风格，卡片内仍优先滚正文" },
];

const HANDOFF_OPTIONS: Array<{ value: ThreadMapSettings["defaultHandoffScope"]; label: string }> = [
  { value: "full_until_turn", label: "完整历史（默认）" },
  { value: "recent_k_turns", label: "最近 K 轮" },
];

const GENUI_OPTIONS: Array<{ value: ThreadMapSettings["genUiRenderMode"]; label: string; hint: string }> = [
  { value: "auto", label: "自动检测", hint: "装了 Gen-UI 就渲染卡片（默认）" },
  { value: "always", label: "始终渲染卡片", hint: "图表与交互应用仍提示去原窗口" },
  { value: "markdown", label: "原始 Markdown", hint: "按纯文本代码块展示" },
];

export function SettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const settings = useSettings(threadMapSettings);
  const c = theme.colors;
  const values = settings.status === "ready" ? settings.values : DEFAULT_THREADMAP_SETTINGS;
  const [recentInput, setRecentInput] = useState(String(values.defaultRecentTurnCount));
  const [newWord, setNewWord] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setRecentInput(String(values.defaultRecentTurnCount));
  }, [values.defaultRecentTurnCount]);

  async function patch(next: Partial<ThreadMapSettings>) {
    if (settings.status !== "ready") return;
    setNotice("");
    const ok = await settings.save({ ...settings.values, ...next }, settings.revision);
    if (ok) setNotice("已保存并实时生效");
  }

  function applyRecentCount() {
    const parsed = Number.parseInt(recentInput.trim(), 10);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 50) {
      setRecentInput(String(values.defaultRecentTurnCount));
      return;
    }
    if (parsed !== values.defaultRecentTurnCount) void patch({ defaultRecentTurnCount: parsed });
  }

  function addQuickWord() {
    const word = newWord.trim();
    if (!word || word.length > 24) return;
    if (values.quickWords.includes(word) || values.quickWords.length >= 16) { setNewWord(""); return; }
    setNewWord("");
    void patch({ quickWords: [...values.quickWords, word] });
  }

  function removeQuickWord(word: string) {
    void patch({ quickWords: values.quickWords.filter(w => w !== word) });
  }

  const metrics = fontMetricsForSize(values.fontSize);

  const section = (title: string, desc: string, body: React.ReactNode) => (
    <View style={{ backgroundColor: c.surface1, borderWidth: 1, borderColor: c.border, borderRadius: 12, padding: 14, gap: 10 }}>
      <View style={{ gap: 3 }}>
        <Text style={{ color: c.foreground, fontSize: 14, fontWeight: "700" }}>{title}</Text>
        <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{desc}</Text>
      </View>
      {body}
    </View>
  );

  const chip = (label: string, active: boolean, onPress: () => void, hint?: string) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      disabled={settings.saving || settings.status !== "ready"}
      onPress={onPress}
      style={{
        paddingHorizontal: 12,
        paddingVertical: 7,
        borderRadius: 9,
        borderWidth: 1,
        borderColor: active ? c.accent : c.border,
        backgroundColor: active ? c.surface0 : c.surface1,
        opacity: settings.saving ? 0.6 : 1,
      }}
    >
      <Text style={{ color: active ? c.accent : c.foreground, fontSize: 12.5, fontWeight: active ? "700" : "500" }}>
        {hint ? `${label} · ${hint}` : label}
      </Text>
    </Pressable>
  );

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.surface0 }} contentContainerStyle={{ padding: layout.compact ? 14 : 22, gap: 14, maxWidth: 720 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <View style={{ gap: 2 }}>
          <Text style={{ color: c.foreground, fontSize: 18, fontWeight: "700" }}>脉络图设置</Text>
          <Text style={{ color: c.foregroundMuted, fontSize: 12.5 }}>修改后自动保存并在画布中实时生效</Text>
        </View>
        {!!notice && <Text style={{ color: c.statusSuccess, fontSize: 12 }}>{notice}</Text>}
      </View>

      {settings.status === "loading" && <Text style={{ color: c.foregroundMuted }}>正在读取设置…</Text>}
      {(settings.status === "error" || settings.status === "invalid") && (
        <View style={{ backgroundColor: c.surface1, borderWidth: 1, borderColor: c.statusDanger, borderRadius: 10, padding: 12, gap: 8 }}>
          <Text style={{ color: c.statusDanger, fontSize: 12.5 }}>设置读取异常：{settings.error}</Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Pressable accessibilityRole="button" onPress={() => { void settings.reload(); }} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: c.border }}>
              <Text style={{ color: c.foreground, fontSize: 12 }}>重新读取</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => { void settings.reset(); }} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: c.accent }}>
              <Text style={{ color: c.accent, fontSize: 12 }}>恢复默认</Text>
            </Pressable>
          </View>
        </View>
      )}
      {!!settings.saveError && <Text style={{ color: c.statusDanger, fontSize: 12 }}>保存失败：{settings.saveError}</Text>}

      {section(
        "卡片字体大小",
        "控制画布卡片正文的字号，行高会自动按比例联动。",
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {FONT_OPTIONS.map(opt => chip(opt.label, values.fontSize === opt.value, () => { void patch({ fontSize: opt.value }); }, opt.hint))}
          </View>
          <View style={{ backgroundColor: c.surface0, borderWidth: 1, borderColor: c.border, borderRadius: 8, padding: 10 }}>
            <Text style={{ color: c.foreground, fontSize: metrics.titleFontSize, fontWeight: "700", marginBottom: 4 }}>预览卡片标题</Text>
            <Text style={{ color: c.foregroundMuted, fontSize: metrics.bodyFontSize, lineHeight: metrics.bodyLineHeight }}>
              这是当前字号与行高的实时预览效果。多行内容会自动保持舒适的呼吸感，方便在画布上快速扫读。
            </Text>
          </View>
        </View>,
      )}

      {section(
        "卡片尺寸",
        "调整画布中每张轮次卡片的默认宽高。",
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {CARD_SIZE_OPTIONS.map(opt => chip(opt.label, values.cardSize === opt.value, () => { void patch({ cardSize: opt.value }); }, opt.hint))}
        </View>,
      )}

      {section(
        "画布滚轮缩放习惯",
        "卡片正文区滚轮始终优先滚动文字，这里控制空白画布区域的滚轮行为。",
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {WHEEL_OPTIONS.map(opt => chip(opt.label, values.wheelZoomMode === opt.value, () => { void patch({ wheelZoomMode: opt.value }); }, opt.hint))}
        </View>,
      )}

      {section(
        "详情抽屉 Gen-UI 渲染模式",
        "控制抽屉详情页如何展示 ```ui / ```app 交互块：默认自动匹配原窗口效果。",
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {GENUI_OPTIONS.map(opt => chip(opt.label, values.genUiRenderMode === opt.value, () => { void patch({ genUiRenderMode: opt.value }); }, opt.hint))}
        </View>,
      )}

      {section(
        "分叉默认携带上下文",
        "从某个节点创建新分支时，默认勾选的历史携带范围。",
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {HANDOFF_OPTIONS.map(opt => chip(opt.label, values.defaultHandoffScope === opt.value, () => { void patch({ defaultHandoffScope: opt.value }); }))}
          </View>
          {values.defaultHandoffScope === "recent_k_turns" && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Text style={{ color: c.foregroundMuted, fontSize: 12.5 }}>默认携带最近</Text>
              <TextInput
                value={recentInput}
                onChangeText={setRecentInput}
                onBlur={applyRecentCount}
                onSubmitEditing={applyRecentCount}
                keyboardType="numeric"
                style={{ width: 64, color: c.foreground, backgroundColor: c.surface0, borderWidth: 1, borderColor: c.border, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5, fontSize: 13 }}
              />
              <Text style={{ color: c.foregroundMuted, fontSize: 12.5 }}>轮（1–50）</Text>
            </View>
          )}
        </View>,
      )}

      {section(
        "分叉快捷词管理",
        "新建分支卡片里可一键点击填入的常用引导词（最多 16 个）。",
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {values.quickWords.map(word => (
              <View key={word} style={{ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: c.surface0, borderWidth: 1, borderColor: c.border, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
                <Text style={{ color: c.foreground, fontSize: 12 }}>{word}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={`删除 ${word}`} onPress={() => removeQuickWord(word)}>
                  <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>×</Text>
                </Pressable>
              </View>
            ))}
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <TextInput
              value={newWord}
              onChangeText={setNewWord}
              onSubmitEditing={addQuickWord}
              placeholder="输入新快捷词…"
              placeholderTextColor={c.foregroundMuted}
              style={{ flex: 1, color: c.foreground, backgroundColor: c.surface0, borderWidth: 1, borderColor: c.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, fontSize: 12.5 }}
            />
            <Pressable accessibilityRole="button" disabled={!newWord.trim() || values.quickWords.length >= 16} onPress={addQuickWord} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: c.accent, opacity: !newWord.trim() || values.quickWords.length >= 16 ? 0.45 : 1 }}>
              <Text style={{ color: c.accent, fontSize: 12, fontWeight: "600" }}>添加</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => { void patch({ quickWords: [...DEFAULT_QUICK_WORDS] }); }} style={{ paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: c.border }}>
              <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>重置快捷词</Text>
            </Pressable>
          </View>
        </View>,
      )}

      <View style={{ flexDirection: "row", justifyContent: "flex-end", paddingTop: 4 }}>
        <Pressable
          accessibilityRole="button"
          disabled={settings.saving}
          onPress={() => { void settings.reset().then(ok => { if (ok) setNotice("已恢复全部默认设置"); }); }}
          style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 9, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface1, opacity: settings.saving ? 0.5 : 1 }}
        >
          <Text style={{ color: c.foreground, fontSize: 12.5, fontWeight: "600" }}>恢复默认设置</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}
