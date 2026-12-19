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
import { useThreadMapT } from "../i18n";

export function SettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const { t } = useThreadMapT();
  const settings = useSettings(threadMapSettings);
  const c = theme.colors;
  const values = settings.status === "ready" ? settings.values : DEFAULT_THREADMAP_SETTINGS;
  const [recentInput, setRecentInput] = useState(String(values.defaultRecentTurnCount));
  const [newWord, setNewWord] = useState("");
  const [notice, setNotice] = useState("");

  const FONT_OPTIONS: Array<{ value: ThreadMapSettings["fontSize"]; label: string; hint: string }> = [
    { value: "sm", label: t("fontSm"), hint: "12px" },
    { value: "md", label: t("fontMd"), hint: "13px" },
    { value: "lg", label: t("fontLg"), hint: "14.5px" },
    { value: "xl", label: t("fontXl"), hint: "16px" },
  ];
  const CARD_SIZE_OPTIONS: Array<{ value: ThreadMapSettings["cardSize"]; label: string; hint: string }> = [
    { value: "compact", label: t("cardCompact"), hint: "280×210" },
    { value: "standard", label: t("cardStandard"), hint: "320×240" },
    { value: "large", label: t("cardLarge"), hint: "380×280" },
  ];
  const WHEEL_OPTIONS: Array<{ value: ThreadMapSettings["wheelZoomMode"]; label: string; hint: string }> = [
    { value: "direct", label: t("wheelDirect"), hint: t("wheelDirectHint") },
    { value: "modifier", label: t("wheelModifier"), hint: t("wheelModifierHint") },
  ];
  const HANDOFF_OPTIONS: Array<{ value: ThreadMapSettings["defaultHandoffScope"]; label: string }> = [
    { value: "full_until_turn", label: t("handoffFullDefault") },
    { value: "recent_k_turns", label: t("handoffRecentK") },
  ];
  const GENUI_OPTIONS: Array<{ value: ThreadMapSettings["genUiRenderMode"]; label: string; hint: string }> = [
    { value: "auto", label: t("genUiAuto"), hint: t("genUiAutoHint") },
    { value: "always", label: t("genUiAlways"), hint: t("genUiAlwaysHint") },
    { value: "markdown", label: t("genUiMarkdown"), hint: t("genUiMarkdownHint") },
  ];

  useEffect(() => {
    setRecentInput(String(values.defaultRecentTurnCount));
  }, [values.defaultRecentTurnCount]);

  async function patch(next: Partial<ThreadMapSettings>) {
    if (settings.status !== "ready") return;
    setNotice("");
    const ok = await settings.save({ ...settings.values, ...next }, settings.revision);
    if (ok) setNotice(t("settingsSaved"));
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
          <Text style={{ color: c.foreground, fontSize: 18, fontWeight: "700" }}>{t("settingsTitle")}</Text>
          <Text style={{ color: c.foregroundMuted, fontSize: 12.5 }}>{t("settingsSubtitle")}</Text>
        </View>
        {!!notice && <Text style={{ color: c.statusSuccess, fontSize: 12 }}>{notice}</Text>}
      </View>

      {settings.status === "loading" && <Text style={{ color: c.foregroundMuted }}>{t("settingsLoading")}</Text>}
      {(settings.status === "error" || settings.status === "invalid") && (
        <View style={{ backgroundColor: c.surface1, borderWidth: 1, borderColor: c.statusDanger, borderRadius: 10, padding: 12, gap: 8 }}>
          <Text style={{ color: c.statusDanger, fontSize: 12.5 }}>{t("settingsLoadError")} ({settings.error})</Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Pressable accessibilityRole="button" onPress={() => { void settings.reload(); }} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: c.border }}>
              <Text style={{ color: c.foreground, fontSize: 12 }}>{t("retry")}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => { void settings.reset(); }} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: c.accent }}>
              <Text style={{ color: c.accent, fontSize: 12 }}>{t("settingsRestoreDefaults")}</Text>
            </Pressable>
          </View>
        </View>
      )}
      {!!settings.saveError && <Text style={{ color: c.statusDanger, fontSize: 12 }}>{settings.saveError}</Text>}

      {section(
        t("settingsFontTitle"),
        t("settingsFontDesc"),
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {FONT_OPTIONS.map(opt => chip(opt.label, values.fontSize === opt.value, () => { void patch({ fontSize: opt.value }); }, opt.hint))}
          </View>
          <View style={{ backgroundColor: c.surface0, borderWidth: 1, borderColor: c.border, borderRadius: 8, padding: 10 }}>
            <Text style={{ color: c.foreground, fontSize: metrics.titleFontSize, fontWeight: "700", marginBottom: 4 }}>{t("settingsPreviewTitle")}</Text>
            <Text style={{ color: c.foregroundMuted, fontSize: metrics.bodyFontSize, lineHeight: metrics.bodyLineHeight }}>
              {t("settingsPreviewBody")}
            </Text>
          </View>
        </View>,
      )}

      {section(
        t("settingsCardSizeTitle"),
        t("settingsCardSizeDesc"),
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {CARD_SIZE_OPTIONS.map(opt => chip(opt.label, values.cardSize === opt.value, () => { void patch({ cardSize: opt.value }); }, opt.hint))}
        </View>,
      )}

      {section(
        t("settingsWheelTitle"),
        t("settingsWheelDesc"),
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {WHEEL_OPTIONS.map(opt => chip(opt.label, values.wheelZoomMode === opt.value, () => { void patch({ wheelZoomMode: opt.value }); }, opt.hint))}
        </View>,
      )}

      {section(
        t("settingsGenUiTitle"),
        t("settingsGenUiDesc"),
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {GENUI_OPTIONS.map(opt => chip(opt.label, values.genUiRenderMode === opt.value, () => { void patch({ genUiRenderMode: opt.value }); }, opt.hint))}
        </View>,
      )}

      {section(
        t("settingsHandoffTitle"),
        t("settingsHandoffDesc"),
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {HANDOFF_OPTIONS.map(opt => chip(opt.label, values.defaultHandoffScope === opt.value, () => { void patch({ defaultHandoffScope: opt.value }); }))}
          </View>
          {values.defaultHandoffScope === "recent_k_turns" && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Text style={{ color: c.foregroundMuted, fontSize: 12.5 }}>{t("settingsRecentPrefix")}</Text>
              <TextInput
                value={recentInput}
                onChangeText={setRecentInput}
                onBlur={applyRecentCount}
                onSubmitEditing={applyRecentCount}
                keyboardType="numeric"
                style={{ width: 64, color: c.foreground, backgroundColor: c.surface0, borderWidth: 1, borderColor: c.border, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5, fontSize: 13 }}
              />
              <Text style={{ color: c.foregroundMuted, fontSize: 12.5 }}>{t("settingsRecentSuffix")}</Text>
            </View>
          )}
        </View>,
      )}

      {section(
        t("settingsQuickWordsTitle"),
        t("settingsQuickWordsDesc"),
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {values.quickWords.map(word => (
              <View key={word} style={{ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: c.surface0, borderWidth: 1, borderColor: c.border, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
                <Text style={{ color: c.foreground, fontSize: 12 }}>{word}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={word} onPress={() => removeQuickWord(word)}>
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
              placeholder={t("settingsQuickWordPlaceholder")}
              placeholderTextColor={c.foregroundMuted}
              style={{ flex: 1, color: c.foreground, backgroundColor: c.surface0, borderWidth: 1, borderColor: c.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, fontSize: 12.5 }}
            />
            <Pressable accessibilityRole="button" disabled={!newWord.trim() || values.quickWords.length >= 16} onPress={addQuickWord} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: c.accent, opacity: !newWord.trim() || values.quickWords.length >= 16 ? 0.45 : 1 }}>
              <Text style={{ color: c.accent, fontSize: 12, fontWeight: "600" }}>{t("add")}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => { void patch({ quickWords: [...DEFAULT_QUICK_WORDS] }); }} style={{ paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: c.border }}>
              <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{t("settingsResetQuickWords")}</Text>
            </Pressable>
          </View>
        </View>,
      )}

      <View style={{ flexDirection: "row", justifyContent: "flex-end", paddingTop: 4 }}>
        <Pressable
          accessibilityRole="button"
          disabled={settings.saving}
          onPress={() => { void settings.reset().then(ok => { if (ok) setNotice(t("settingsResetDone")); }); }}
          style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 9, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface1, opacity: settings.saving ? 0.5 : 1 }}
        >
          <Text style={{ color: c.foreground, fontSize: 12.5, fontWeight: "600" }}>{t("settingsRestoreDefaults")}</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}
