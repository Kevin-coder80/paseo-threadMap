import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Markdown } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Pressable, ScrollView, Text, View } from "react-native";
import type { TurnCard, ToolDetailItem, RichBlockSummary, TurnImageItem } from "../../shared/models";
import type { ThreadMapSettings } from "../../shared/settings";
import { InlineUiRenderer } from "./InlineUiRenderer";
import { getActiveSelectionText, hasActiveTextSelection, observeTextSelection, preserveSelectionOnPress } from "../web";
import { formatQuote } from "../state/branchFlow";
import { releaseProtectedDetail, updateProtectedDetail } from "../state/liveSync";
import { splitDetailSegments } from "../state/inlineUiParser";
import { sanitizeDetailMarkdown } from "../state/markdownPreview";
import { useThreadMapT } from "../i18n";

type Detail = { userContent: string; assistantContent: string; tools: ToolDetailItem[]; richBlocks: RichBlockSummary[]; images?: TurnImageItem[]; hasGenUiPlugin?: boolean; isPartial: boolean; unavailableReason?: string };
type Props = { canFollowUp: boolean; followUpDisabledReason?: string; genUiRenderMode?: ThreadMapSettings["genUiRenderMode"]; onFollowUp(prefillText?: string): void; onCreateBranch(): void; onQuoteBranch(text: string): void; card: TurnCard; theme: PluginWorkspacePanelProps["theme"]; navigation: PluginWorkspacePanelProps["navigation"]; loading: boolean; error: unknown; detail?: Detail; hasPendingPermission?: boolean; retry(): void; close(): void };

function ImageGallery({ items, theme }: { items: TurnImageItem[]; theme: PluginWorkspacePanelProps["theme"] }) {
  const { t } = useThreadMapT();
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const c = theme.colors;
  if (!items.length) return null;
  return <View style={{ gap: 8 }}>
    {items.map(img => {
      const expanded = !!expandedIds[img.id];
      const label = img.alt || img.fileName;
      return <Pressable key={img.id} accessibilityRole="button" onPress={() => setExpandedIds(old => ({ ...old, [img.id]: !old[img.id] }))} style={{ borderWidth: 1, borderColor: c.border, borderRadius: 10, backgroundColor: c.surface0, padding: 8, gap: 6 }}>
        <Image source={{ uri: img.uri }} resizeMode="contain" style={{ width: "100%", height: expanded ? 420 : 180, borderRadius: 6 }} />
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <Text numberOfLines={1} style={{ flex: 1, color: c.foregroundMuted, fontSize: 11 }}>{label || t("imageLabel")}</Text>
          <Text style={{ color: c.accent, fontSize: 11, fontWeight: "500" }}>{expanded ? t("collapse") : t("zoomIn")}</Text>
        </View>
      </Pressable>;
    })}
  </View>;
}

export function DetailDrawer({ canFollowUp, followUpDisabledReason, genUiRenderMode = "auto", onFollowUp, onCreateBranch, onQuoteBranch, card, theme, navigation, loading, error, detail: incomingDetail, hasPendingPermission, retry, close }: Props) {
  const { t } = useThreadMapT();
  const container = useRef<View>(null), content = useRef<View>(null), selectionToolbar = useRef<View>(null);
  const [selectedText, setSelectedText] = useState("");
  const [protectedDetail, setProtectedDetail] = useState({ shown: incomingDetail, pending: undefined as Detail | undefined });
  useEffect(() => { setProtectedDetail(old => updateProtectedDetail(old, incomingDetail, hasActiveTextSelection(container))); }, [incomingDetail]);
  useEffect(() => observeTextSelection(container, active => { setSelectedText(getActiveSelectionText(content)); if (!active) setProtectedDetail(releaseProtectedDetail); }), []);
  useEffect(() => selectedText ? preserveSelectionOnPress(selectionToolbar) : undefined, [!!selectedText]);
  const detail = protectedDetail.shown;
  const replying = card.turnStatus === "streaming" || card.toolStatus === "running";
  const userImages = (detail?.images ?? []).filter(img => img.source === "user");
  const assistantImages = (detail?.images ?? []).filter(img => img.source === "assistant");
  const userMarkdown = detail ? sanitizeDetailMarkdown(detail.userContent || "", false) : "";
  const renderGenUi = genUiRenderMode === "always" || (genUiRenderMode === "auto" && !!detail?.hasGenUiPlugin);
  const rawAssistant = detail ? sanitizeDetailMarkdown(detail.assistantContent || "", assistantImages.length > 0) : "";
  const assistantSegments = detail ? (renderGenUi ? splitDetailSegments(detail.assistantContent || "", assistantImages.length > 0) : rawAssistant ? [{ kind: "markdown" as const, text: rawAssistant }] : []) : [];
  const c = theme.colors;
  const openNative = () => navigation?.openAgent({ agentId: card.agentId });
  const pill = (label: string, action: () => void, opts?: { disabled?: boolean; accent?: boolean; warn?: boolean }) => (
    <Pressable accessibilityRole="button" disabled={opts?.disabled} onPress={action} style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, borderWidth: 1, borderColor: opts?.warn ? c.statusWarning : opts?.accent ? c.accent : c.border, backgroundColor: c.surface0, opacity: opts?.disabled ? 0.45 : 1 }}>
      <Text style={{ color: opts?.disabled ? c.foregroundMuted : opts?.warn ? c.statusWarning : opts?.accent ? c.accent : c.foreground, fontSize: 12, fontWeight: "500" }}>{label}</Text>
    </Pressable>
  );

  return <View ref={container} style={{ flex: 1, minWidth: 0, backgroundColor: c.surface1, borderLeftWidth: 1, borderColor: c.border }}>
    <View style={{ paddingHorizontal: 16, paddingVertical: 11, borderBottomWidth: 1, borderColor: c.border, flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
      <Text style={{ color: c.foreground, fontSize: 14, fontWeight: "700" }}>{t("turnDetailTitle", { turn: card.displayOrder + 1 })}</Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        {pill(t("branch"), onCreateBranch, { disabled: card.turnStatus !== "completed" })}
        {navigation && pill(hasPendingPermission ? t("approve") : t("nativeSession"), openNative, { warn: hasPendingPermission })}
        {pill(t("close"), close)}
      </View>
    </View>
    {!!selectedText && <View ref={selectionToolbar} style={{ paddingHorizontal: 16, paddingVertical: 8, backgroundColor: c.surface0, borderBottomWidth: 1, borderColor: c.border, flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{t("selectedTextLabel")}</Text>
      {pill(t("quoteFollowUp"), () => { onFollowUp(formatQuote(selectedText)); setSelectedText(""); }, { disabled: !canFollowUp, accent: canFollowUp })}
      {pill(t("quoteBranch"), () => { onQuoteBranch(selectedText); setSelectedText(""); }, { disabled: card.turnStatus !== "completed", accent: card.turnStatus === "completed" })}
    </View>}
    <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
      <View ref={content} style={{ gap: 16 }}>
        {loading && !detail && <Text style={{ color: c.foregroundMuted, fontSize: 13 }}>{t("loadingDetail")}</Text>}
        {!!error && !detail && <View style={{ backgroundColor: c.surface0, borderWidth: 1, borderColor: c.statusDanger, borderRadius: 10, padding: 12, gap: 8 }}>
          <Text style={{ color: c.statusDanger, fontSize: 13 }}>{t("detailLoadFailed", { error: error instanceof Error ? error.message : t("olderCursorUnavailable") })}</Text>
          <View style={{ flexDirection: "row" }}>{pill(t("retry"), retry, { accent: true })}</View>
        </View>}
        {detail && <>
          {detail.isPartial && <View style={{ backgroundColor: c.surface0, borderWidth: 1, borderColor: c.statusWarning, borderRadius: 10, padding: 12, gap: 8 }}>
            <Text style={{ color: c.statusWarning, fontSize: 13 }}>{t("detailPartial", { reason: detail.unavailableReason || t("olderCursorUnavailable") })}</Text>
            <View style={{ flexDirection: "row" }}>{pill(t("retry"), retry, { accent: true })}</View>
          </View>}
          {detail.richBlocks.filter(block => block.kind === "inherited_context").map((block, i) => (
            <View key={i} style={{ alignSelf: "flex-start", backgroundColor: c.surface0, borderWidth: 1, borderColor: c.border, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 }}>
              <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{block.summary}</Text>
            </View>
          ))}
          <View style={{ backgroundColor: c.surface0, borderWidth: 1, borderColor: c.border, borderRadius: 10, padding: 12, gap: 8 }}>
            <Text style={{ color: c.foregroundMuted, fontSize: 11.5, fontWeight: "600" }}>{t("promptLabel")}</Text>
            {userMarkdown ? <Markdown>{userMarkdown}</Markdown> : !userImages.length && <Text style={{ color: c.foregroundMuted, fontSize: 13 }}>{t("noText")}</Text>}
            <ImageGallery items={userImages} theme={theme} />
          </View>
          <View style={{ gap: 10 }}>
            <Text style={{ color: c.foregroundMuted, fontSize: 11.5, fontWeight: "600" }}>{t("answerLabel")}</Text>
            {assistantSegments.length > 0 ? assistantSegments.map((seg, i) => {
              if (seg.kind === "markdown") return <Markdown key={`md-${i}`}>{seg.text}</Markdown>;
              if (seg.kind === "ui") return <InlineUiRenderer key={`ui-${i}`} nodes={seg.nodes} theme={theme} onActionText={text => onFollowUp(text)} onOpenNative={navigation ? openNative : undefined} />;
              return <View key={`un-${i}`} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: c.surface0, borderWidth: 1, borderColor: c.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9 }}>
                <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{seg.label}</Text>
                {navigation && <Pressable accessibilityRole="button" onPress={openNative}><Text style={{ color: c.accent, fontSize: 12, fontWeight: "500" }}>{t("openNativeSession")}</Text></Pressable>}
              </View>;
            }) : !assistantImages.length && !replying && <Text style={{ color: c.foregroundMuted, fontSize: 13 }}>{t("noAnswerYet")}</Text>}
            <ImageGallery items={assistantImages} theme={theme} />
            {replying && <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingTop: 2 }}>
              <ActivityIndicator size="small" color={c.accent} />
              <Text style={{ color: c.accent, fontSize: 12 }}>{!assistantSegments.length && card.toolStatus === "running" ? t("callingTools") : t("streamingReply")}</Text>
            </View>}
          </View>
          {detail.richBlocks.some(block => block.kind !== "inherited_context") && <View style={{ backgroundColor: c.surface0, borderWidth: 1, borderColor: c.border, borderRadius: 10, padding: 12, gap: 6 }}>
            <Text style={{ color: c.foregroundMuted, fontSize: 11.5, fontWeight: "600" }}>{t("otherRichContent")}</Text>
            {detail.richBlocks.filter(block => block.kind !== "inherited_context").map((block, i) => <Text key={i} style={{ color: c.foregroundMuted, fontSize: 12, lineHeight: 18 }}>{block.summary}</Text>)}
          </View>}
        </>}
      </View>
    </ScrollView>
    <View style={{ paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1, borderColor: c.border, backgroundColor: c.surface1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
      <Text numberOfLines={1} style={{ flex: 1, color: c.foregroundMuted, fontSize: 12 }}>
        {canFollowUp ? t("continueFollowUpHint") : (followUpDisabledReason || t("cannotFollowUp"))}
      </Text>
      <Pressable
        accessibilityRole="button"
        disabled={!canFollowUp}
        onPress={() => onFollowUp()}
        style={{
          paddingHorizontal: 14,
          paddingVertical: 7,
          borderRadius: 8,
          backgroundColor: canFollowUp ? c.accent : c.surface0,
          borderWidth: canFollowUp ? 0 : 1,
          borderColor: c.border,
          opacity: canFollowUp ? 1 : 0.6,
        }}
      >
        <Text style={{ color: canFollowUp ? c.surface0 : c.foregroundMuted, fontSize: 12.5, fontWeight: "600" }}>
          {t("continueFollowUp")}
        </Text>
      </Pressable>
    </View>
  </View>;
}
