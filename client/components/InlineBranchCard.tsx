import { usePaseo, useRpc } from "@getpaseo/plugin/client";
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { TextInput } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { createBranchRpc, previewBranchRpc, recoverBranchRpc, sendFollowUpRpc } from "../../shared/contracts";
import type { CardPosition, SessionGroup, TurnCard } from "../../shared/models";
import { cardDimensionsForSize, type ThreadMapSettings } from "../../shared/settings";
import { appendQuickWord, DEFAULT_QUICK_WORDS } from "../state/draftStore";
import type { DraftStore } from "../state/draftStore";
import { parseRecentTurnCount, previewThenCreate, recoveryActions, verifiedCombination } from "../state/branchFlow";
import type { BranchDraft, BranchPreview, BranchResult } from "../state/branchFlow";
import { bindComposerSubmit, webCardShadowStyle, webDataProps, webDragHandleStyle, webVerticalResizeStyle } from "../web";
import type { InlineMode } from "../state/canvasMath";
import { sendInlineFollowUp } from "../state/inlineFollowUp";
import { useThreadMapT } from "../i18n";

type Props = { mode: InlineMode; workspaceId: string; card: TurnCard; session?: SessionGroup; position: CardPosition; drafts: DraftStore; settings?: ThreadMapSettings; theme: PluginWorkspacePanelProps["theme"]; navigation: PluginWorkspacePanelProps["navigation"]; onClose(): void; onChanged(): void; onHeight(height: number): void };
type Model = NonNullable<Awaited<ReturnType<ReturnType<typeof usePaseo>["providers"]["listModels"]>>["models"]>[number];
type Mode = NonNullable<Awaited<ReturnType<ReturnType<typeof usePaseo>["providers"]["listModes"]>>["modes"]>[number];
let operationCounter = 0;
const nextOperation = () => `branch-${Date.now()}-${++operationCounter}-${Math.random().toString(36).slice(2)}`;
export const INLINE_DRAG_ID = "__threadmap_inline_branch__";

export function InlineBranchCard(props: Props) {
  return props.mode === "followup" ? <InlineFollowUpCard {...props} /> : <InlineContextBranchCard {...props} />;
}
function InlineContextBranchCard({ workspaceId, card, session, position, drafts, settings, theme, navigation, onClose, onChanged, onHeight }: Props) {
  const { t } = useThreadMapT();
  const paseo = usePaseo(), previewRpc = useRpc(previewBranchRpc), createRpc = useRpc(createBranchRpc), recoverRpc = useRpc(recoverBranchRpc), c = theme.colors;
  const [draft, setDraft] = useState(() => {
    const existing = drafts.getBranchOptions(card.cardId);
    if (settings && !existing.prompt && !existing.provider && !existing.operationId) {
      const next = { ...existing, scope: settings.defaultHandoffScope, recentTurnCount: settings.defaultRecentTurnCount };
      drafts.setBranchOptions(card.cardId, next);
      return next;
    }
    return existing;
  });
  const [providers, setProviders] = useState<string[]>([]), [models, setModels] = useState<Model[]>([]), [modes, setModes] = useState<Mode[]>([]);
  const [preview, setPreview] = useState<BranchPreview | null>(null), [message, setMessage] = useState("");
  const [busy, setBusy] = useState(() => drafts.isSending(`branch:${card.cardId}`));
  const [expanded, setExpanded] = useState(false), [adding, setAdding] = useState(false), [newWord, setNewWord] = useState("");
  const [recentText, setRecentText] = useState(() => String(draft.recentTurnCount));
  useEffect(() => { setRecentText(String(draft.recentTurnCount)); }, [draft.recentTurnCount]);
  const [words, setWords] = useState(() => drafts.getCustomQuickWords());
  const input = useRef<React.ElementRef<typeof TextInput>>(null), submitRef = useRef<() => void>(() => {}), mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => bindComposerSubmit(input, () => submitRef.current()), []);
  useEffect(() => drafts.subscribe(() => { setDraft(drafts.getBranchOptions(card.cardId)); setBusy(drafts.isSending(`branch:${card.cardId}`)); setWords(drafts.getCustomQuickWords()); }), [drafts, card.cardId]);
  useEffect(() => { let active = true; void paseo.providers.listAvailable().then(r => {
    if (!active) return;
    if (r.error) { setMessage("无法获取可用 Provider"); return; }
    const available = r.providers.filter(p => p.available && !p.error).map(p => p.provider); setProviders(available);
    const current = drafts.getBranchOptions(card.cardId);
    if (!current.provider && !current.operationId && !drafts.isSending(`branch:${card.cardId}`)) {
      const provider = session?.providerId && available.includes(session.providerId) ? session.providerId : available[0];
      if (provider) drafts.setBranchOptions(card.cardId, { ...current, provider, model: provider === session?.providerId ? session.currentModelId ?? "" : "" });
    }
  }).catch(() => { if (active) setMessage("无法获取可用 Provider"); }); return () => { active = false; }; }, [paseo, card.cardId, drafts, session?.providerId, session?.currentModelId]);
  useEffect(() => { let active = true; setModels([]); setModes([]); if (!draft.provider) return;
    void Promise.allSettled([paseo.providers.listModels(draft.provider), paseo.providers.listModes(draft.provider)]).then(([m, d]) => {
      if (!active) return;
      if (m.status === "fulfilled" && !m.value.error) {
        const available = (m.value.models ?? []).filter(x => x.isSelectable !== false); setModels(available);
        const current = drafts.getBranchOptions(card.cardId);
        if (current.provider === draft.provider && !current.model && !current.operationId && !drafts.isSending(`branch:${card.cardId}`) && available[0]) drafts.setBranchOptions(card.cardId, { ...current, model: available[0].id });
      } else setMessage("无法获取目标模型");
      if (d.status === "fulfilled" && !d.value.error) setModes(d.value.modes ?? []);
    }); return () => { active = false; };
  }, [paseo, draft.provider, card.cardId, drafts]);
  const locked = !!draft.operationId || busy;
  function update(patch: Partial<BranchDraft>) {
    const current = drafts.getBranchOptions(card.cardId);
    if (current.operationId || drafts.isSending(`branch:${card.cardId}`)) return;
    setPreview(null); setMessage(""); drafts.setBranchOptions(card.cardId, { ...current, ...patch, confirmed: false });
  }
  function finish(result: BranchResult, current: BranchDraft) {
    if (result.phase === "completed") { drafts.clearBranchDraft(card.cardId); onChanged(); onClose(); }
    else { drafts.setBranchOptions(card.cardId, { ...current, result }); if (result.branchEdge) onChanged(); }
  }
  async function submit() {
    const initial = drafts.getBranchOptions(card.cardId), key = `branch:${card.cardId}`;
    if (!initial.prompt.trim() || !initial.provider || !initial.model || initial.operationId || !drafts.beginSending(key)) return;
    setMessage(""); let current: BranchDraft | undefined;
    try {
      const checked = await previewThenCreate(initial,
        () => previewRpc({ workspaceId, sourceAgentId: card.agentId, sourceCardId: card.cardId, targetProvider: initial.provider, targetModel: initial.model, newPrompt: initial.prompt, handoffScope: initial.scope, recentTurnCount: initial.recentTurnCount }),
        async p => {
          if (!mounted.current) throw new Error("preview_abandoned");
          current = { ...initial, operationId: nextOperation(), cutPoint: p.cutPoint };
          drafts.setBranchOptions(card.cardId, current);
          return createRpc({ workspaceId, clientOperationId: current.operationId!, sourceAgentId: card.agentId, sourceCardId: card.cardId, cutPoint: p.cutPoint, targetConfig: { provider: current.provider, model: current.model, ...(current.modeId ? { modeId: current.modeId } : {}), ...(current.thinkingOptionId ? { thinkingOptionId: current.thinkingOptionId } : {}) }, handoffScope: current.scope, recentTurnCount: current.recentTurnCount, newPrompt: current.prompt, newTitle: current.prompt.trim().replace(/\s+/g, " ").slice(0, 40), ...(current.confirmed ? { confirmedOverflowAction: "confirm_send" } : {}) });
        });
      if (mounted.current) setPreview(checked.preview);
      if (checked.result && current) finish(checked.result, current);
    } catch (error) {
      if (current) drafts.setBranchOptions(card.cardId, { ...current, result: { phase: "ambiguous_timeout", errorMessage: "创建状态不明确，请先核验，不会自动重发" } });
      else if (mounted.current) { const detail = error instanceof Error ? error.message : ""; setMessage(detail.includes("HISTORY_UNAVAILABLE") ? "历史不可用或存在缺口，请检查来源历史。" : detail.includes("INVALID_CUT_POINT") ? "来源轮次不可用或截点已变化，请刷新后重试。" : "预览失败，请检查来源轮次和宿主连接后重试。"); }
    } finally { drafts.endSending(key); }
  }
  async function recover(action: "register_lineage" | "retry_initial_prompt") {
    const current = drafts.getBranchOptions(card.cardId), id = current.result?.newAgentId, key = `branch:${card.cardId}`;
    if (!id || !current.operationId || !drafts.beginSending(key)) return;
    try { const result = await recoverRpc({ workspaceId, clientOperationId: current.operationId, newAgentId: id, action, ...(action === "retry_initial_prompt" ? { newPrompt: current.prompt, handoffScope: current.scope, recentTurnCount: current.recentTurnCount, ...(current.confirmed ? { confirmedOverflowAction: "confirm_send" } : {}) } : {}) }); finish({ ...result, newAgentId: id }, current); }
    catch { drafts.setBranchOptions(card.cardId, { ...current, result: { ...current.result!, phase: "ambiguous_timeout", errorMessage: "恢复状态不明确，请去原生会话核对" } }); }
    finally { drafts.endSending(key); }
  }
  submitRef.current = () => { void submit(); };
  const chipStyle = (active: boolean) => ({
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: active ? c.accent : c.border,
    backgroundColor: active ? c.accent : c.surface1,
  });
  const choices = (values: { id: string; label: string }[], selected: string, choose: (id: string) => void) => (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 5 }}>
      {values.map(v => {
        const active = v.id === selected;
        return (
          <Pressable key={v.id} accessibilityRole="button" disabled={locked} onPress={() => choose(v.id)} style={chipStyle(active)}>
            <Text style={{ color: active ? c.surface0 : c.foreground, fontSize: 11.5, fontWeight: active ? "600" : "400" }}>{v.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
  const linkAction = (label: string, onPress: () => void, disabled = false) => (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={{ paddingVertical: 2, paddingHorizontal: 4 }}>
      <Text style={{ color: disabled ? c.foregroundMuted : c.accent, fontSize: 12, fontWeight: "500" }}>{label}</Text>
    </Pressable>
  );
  const shown = draft.result;
  const baseWords = settings?.quickWords ?? [...DEFAULT_QUICK_WORDS];
  const mergedWords = [...baseWords, ...words.filter(w => !baseWords.includes(w))];
  const cardWidth = Math.max(settings ? cardDimensionsForSize(settings.cardSize).width : 320, 340);
  const currentModelLabel = models.find(m => m.id === draft.model)?.label || draft.model || t("selectModel");
  const currentScopeLabel = draft.scope === "full_until_turn" ? t("fullHistory") : t("recentTurns", { count: draft.recentTurnCount });
  const thinkingOptions = models.find(m => m.id === draft.model)?.thinkingOptions ?? [];
  const canSend = !locked && !!draft.prompt.trim() && !!draft.provider && !!draft.model;
  return <View onLayout={e => onHeight(e.nativeEvent.layout.height)} {...webDataProps({ threadmapCard: INLINE_DRAG_ID })} style={{ position: "absolute", left: position.x, top: position.y, width: cardWidth, borderStyle: "dashed", borderRadius: 14, borderWidth: 1.5, borderColor: c.accent, backgroundColor: c.surface1, padding: 12, gap: 10, ...webCardShadowStyle(false, c.border) }}>
    <View {...webDataProps({ threadmapDragHandle: INLINE_DRAG_ID })} style={{ height: 12, alignItems: "center", justifyContent: "center", marginTop: -4, ...webDragHandleStyle() }}>
      <Text style={{ color: c.foregroundMuted, fontSize: 12, lineHeight: 12 }}>···</Text>
    </View>
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.accent }} />
        <Text style={{ color: c.foreground, fontSize: 13, fontWeight: "700" }}>{t("newBranch")}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={t("cancelBranchDraft")} disabled={busy} onPress={onClose} style={{ width: 24, height: 24, borderRadius: 6, alignItems: "center", justifyContent: "center", opacity: busy ? 0.4 : 1 }}>
        <Text style={{ color: c.foregroundMuted, fontSize: 13 }}>✕</Text>
      </Pressable>
    </View>
    <TextInput ref={input} autoFocus multiline value={draft.prompt} editable={!locked} onChangeText={prompt => update({ prompt })} placeholder={t("branchPromptPlaceholder")} placeholderTextColor={c.foregroundMuted} style={{ color: c.foreground, backgroundColor: c.surface0, borderColor: c.border, borderWidth: 1, borderRadius: 10, fontSize: 13, lineHeight: 19, minHeight: 80, maxHeight: 260, padding: 10, ...webVerticalResizeStyle() }} />
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 5 }}>
      {mergedWords.map(word => (
        <View key={word} style={{ flexDirection: "row", alignItems: "center", borderRadius: 999, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface0 }}>
          <Pressable accessibilityRole="button" disabled={locked} onPress={() => update({ prompt: appendQuickWord(draft.prompt, word) })} style={{ paddingHorizontal: 8, paddingVertical: 3 }}>
            <Text style={{ color: c.foregroundMuted, fontSize: 11.5 }}>{word}</Text>
          </Pressable>
          {words.includes(word) && (
            <Pressable accessibilityRole="button" disabled={locked} onPress={() => drafts.removeQuickWord(word)} style={{ paddingRight: 6, paddingVertical: 3 }}>
              <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>×</Text>
            </Pressable>
          )}
        </View>
      ))}
      <Pressable accessibilityRole="button" disabled={locked} onPress={() => setAdding(!adding)} style={{ borderRadius: 999, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface0, paddingHorizontal: 8, paddingVertical: 3 }}>
        <Text style={{ color: c.foregroundMuted, fontSize: 11.5 }}>{t("addQuickWord")}</Text>
      </Pressable>
    </View>
    {adding && (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <TextInput value={newWord} onChangeText={setNewWord} placeholder={t("newQuickWordPlaceholder")} placeholderTextColor={c.foregroundMuted} style={{ flex: 1, color: c.foreground, backgroundColor: c.surface0, borderColor: c.border, borderWidth: 1, borderRadius: 8, fontSize: 12, paddingHorizontal: 8, paddingVertical: 5 }} />
        {linkAction(t("add"), () => { drafts.addQuickWord(newWord); setNewWord(""); setAdding(false); }, !newWord.trim())}
        {linkAction(t("cancel"), () => { setNewWord(""); setAdding(false); })}
      </View>
    )}
    <Pressable accessibilityRole="button" onPress={() => setExpanded(!expanded)} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, backgroundColor: c.surface0, borderWidth: 1, borderColor: expanded ? c.accent : c.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7 }}>
      <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 4, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ flexShrink: 1, color: c.foreground, fontSize: 12, fontWeight: "600" }}>{currentModelLabel}</Text>
        <Text numberOfLines={1} style={{ flexShrink: 0, color: c.foregroundMuted, fontSize: 11.5 }}>· {currentScopeLabel}</Text>
      </View>
      <Text style={{ color: c.foregroundMuted, fontSize: 11.5, flexShrink: 0 }}>{expanded ? t("configClose") : t("configOpen")}</Text>
    </Pressable>
    {expanded && (
      <View style={{ backgroundColor: c.surface0, borderRadius: 10, borderWidth: 1, borderColor: c.border, padding: 10, gap: 10 }}>
        <View style={{ gap: 5 }}>
          <Text style={{ color: c.foregroundMuted, fontSize: 11, fontWeight: "600" }}>{t("provider")}</Text>
          {choices(providers.map(id => ({ id, label: id })), draft.provider, provider => update({ provider, model: "", modeId: "", thinkingOptionId: "" }))}
        </View>
        <View style={{ gap: 5 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text style={{ color: c.foregroundMuted, fontSize: 11, fontWeight: "600" }}>{t("model")}</Text>
            <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>{verifiedCombination(draft.provider, draft.model) ? t("verified") : t("unverifiedCombo")}</Text>
          </View>
          <View style={{ backgroundColor: c.surface1, borderRadius: 8, borderWidth: 1, borderColor: c.border, overflow: "hidden" }}>
            <ScrollView nestedScrollEnabled {...webDataProps({ threadmapScroll: "true" })} style={{ maxHeight: 148 }} contentContainerStyle={{ padding: 4, gap: 2 }}>
              {models.map(m => {
                const active = m.id === draft.model;
                return (
                  <Pressable key={m.id} accessibilityRole="button" disabled={locked} onPress={() => update({ model: m.id, thinkingOptionId: "" })} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8, paddingVertical: 6, borderRadius: 6, backgroundColor: active ? c.surface0 : "transparent" }}>
                    <Text numberOfLines={1} style={{ flex: 1, color: active ? c.accent : c.foreground, fontSize: 12, fontWeight: active ? "600" : "400" }}>{m.label || m.id}</Text>
                    {active && <Text style={{ color: c.accent, fontSize: 11.5, fontWeight: "700", marginLeft: 6 }}>✓</Text>}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
        {!!modes.length && (
          <View style={{ gap: 5 }}>
            <Text style={{ color: c.foregroundMuted, fontSize: 11, fontWeight: "600" }}>{t("mode")}</Text>
            {choices([{ id: "", label: t("defaultOption") }, ...modes.map(m => ({ id: m.id, label: m.label }))], draft.modeId, modeId => update({ modeId }))}
          </View>
        )}
        {!!thinkingOptions.length && (
          <View style={{ gap: 5 }}>
            <Text style={{ color: c.foregroundMuted, fontSize: 11, fontWeight: "600" }}>{t("thinkingDepth")}</Text>
            {choices([{ id: "", label: t("defaultOption") }, ...thinkingOptions.map(x => ({ id: x.id, label: x.label }))], draft.thinkingOptionId, thinkingOptionId => update({ thinkingOptionId }))}
          </View>
        )}
        <View style={{ gap: 6 }}>
          <Text style={{ color: c.foregroundMuted, fontSize: 11, fontWeight: "600" }}>{t("handoffScope")}</Text>
          <View style={{ flexDirection: "row", backgroundColor: c.surface1, borderRadius: 8, borderWidth: 1, borderColor: c.border, padding: 2, gap: 2 }}>
            {([["full_until_turn", t("fullHistory")], ["recent_k_turns", t("recentKTurns")]] as const).map(([id, label]) => {
              const active = draft.scope === id;
              return (
                <Pressable key={id} accessibilityRole="button" disabled={locked} onPress={() => update({ scope: id })} style={{ flex: 1, alignItems: "center", paddingVertical: 5, borderRadius: 6, backgroundColor: active ? c.accent : "transparent" }}>
                  <Text style={{ color: active ? c.surface0 : c.foreground, fontSize: 11.5, fontWeight: active ? "600" : "400" }}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
          {draft.scope === "recent_k_turns" && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{t("carryRecentPrefix")}</Text>
              <TextInput accessibilityLabel={t("recentKTurns")} keyboardType="number-pad" editable={!locked} value={recentText} onChangeText={value => { if (!/^\d*$/.test(value)) return; setRecentText(value); const count = parseRecentTurnCount(value); if (count !== null) update({ recentTurnCount: count }); }} onBlur={() => setRecentText(String(drafts.getBranchOptions(card.cardId).recentTurnCount))} style={{ width: 56, color: c.foreground, backgroundColor: c.surface1, borderColor: c.border, borderWidth: 1, borderRadius: 6, fontSize: 12, paddingHorizontal: 8, paddingVertical: 4, textAlign: "center" }} />
              <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{t("carryRecentSuffix")}</Text>
            </View>
          )}
        </View>
      </View>
    )}
    {preview && <View style={{ gap: 4, backgroundColor: c.surface0, borderRadius: 8, padding: 8 }}>{!!preview.sharedCwdWarning && <Text style={{ color: c.statusWarning, fontSize: 12 }}>{preview.sharedCwdWarning}</Text>}{!!preview.blockedReason && <Text style={{ color: preview.budget.exceedsLimit ? c.statusWarning : c.statusDanger, fontSize: 12 }}>{preview.blockedReason}</Text>}{preview.targetSupportStatus === "unavailable" && <Text style={{ color: c.statusDanger, fontSize: 12 }}>{t("targetModelUnavailable")}</Text>}{preview.budget.exceedsLimit && <View style={{ gap: 4 }}><Pressable accessibilityRole="checkbox" accessibilityState={{ checked: draft.confirmed }} onPress={() => { const current = drafts.getBranchOptions(card.cardId); if (!current.operationId && !drafts.isSending(`branch:${card.cardId}`)) drafts.setBranchOptions(card.cardId, { ...current, confirmed: !current.confirmed }); }}><Text style={{ color: c.statusWarning, fontSize: 12 }}>{draft.confirmed ? "☑" : "☐"} {t("confirmOverflow")}</Text></Pressable>{linkAction(t("switchRecent5"), () => update({ scope: "recent_k_turns", recentTurnCount: 5 }))}</View>}</View>}
    {!!message && <Text style={{ color: c.statusDanger, fontSize: 12 }}>{message}</Text>}
    {shown && <View style={{ gap: 4, backgroundColor: c.surface0, borderRadius: 8, padding: 8 }}><Text style={{ color: c.statusWarning, fontSize: 12 }}>{t("phaseLabel", { phase: shown.phase })}</Text>{!!shown.errorMessage && <Text style={{ color: c.statusWarning, fontSize: 12 }}>{shown.errorMessage}</Text>}{linkAction(t("checkNativeSession"), () => navigation?.openAgent({ agentId: shown.newAgentId ?? card.agentId }), !navigation)}{!shown.newAgentId && <Text style={{ color: c.statusWarning, fontSize: 12 }}>{t("unknownNewAgent")}</Text>}{recoveryActions(shown).map(a => <View key={a}>{linkAction(a === "register_lineage" ? t("registerLineage") : t("retryFirstPrompt"), () => { void recover(a); }, busy)}</View>)}</View>}
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 2 }}>
      <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>{t("shortcutSendHint")}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={t("sendBranch")} disabled={!canSend} onPress={() => { void submit(); }} style={{ paddingHorizontal: 14, paddingVertical: 6, borderRadius: 8, backgroundColor: canSend ? c.accent : c.surface0, borderWidth: canSend ? 0 : 1, borderColor: c.border, opacity: busy ? 0.55 : 1 }}>
        <Text style={{ color: canSend ? c.surface0 : c.foregroundMuted, fontSize: 12, fontWeight: "600" }}>{busy ? t("creatingBranch") : t("createBranchBtn")}</Text>
      </Pressable>
    </View>
  </View>;
}

function InlineFollowUpCard({ workspaceId, card, position, drafts, settings, theme, navigation, onClose, onChanged, onHeight }: Props) {
  const { t } = useThreadMapT();
  const send = useRpc(sendFollowUpRpc), c = theme.colors;
  const [text, setText] = useState(() => drafts.getFollowUpDraft(card.agentId));
  const [busy, setBusy] = useState(() => drafts.isSending(card.agentId));
  const [words, setWords] = useState(() => drafts.getCustomQuickWords());
  const [adding, setAdding] = useState(false), [newWord, setNewWord] = useState(""), [message, setMessage] = useState("");
  const input = useRef<React.ElementRef<typeof TextInput>>(null), submitRef = useRef<() => void>(() => {});
  useEffect(() => drafts.subscribe(() => { setText(drafts.getFollowUpDraft(card.agentId)); setBusy(drafts.isSending(card.agentId)); setWords(drafts.getCustomQuickWords()); }), [drafts, card.agentId]);
  useEffect(() => bindComposerSubmit(input, () => submitRef.current()), []);
  async function submit() {
    setMessage("");
    const result = await sendInlineFollowUp(drafts, workspaceId, card.agentId, send);
    if (result === "accepted") { onChanged(); onClose(); }
    else if (result === "rejected_running") setMessage(t("followUpRunning"));
    else if (result === "ambiguous") setMessage(t("followUpAmbiguous"));
  }
  submitRef.current = () => { void submit(); };
  const linkAction = (label: string, onPress: () => void, disabled = false) => (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={{ paddingVertical: 2, paddingHorizontal: 4 }}>
      <Text style={{ color: disabled ? c.foregroundMuted : c.accent, fontSize: 12, fontWeight: "500" }}>{label}</Text>
    </Pressable>
  );
  const baseWords = settings?.quickWords ?? [...DEFAULT_QUICK_WORDS];
  const mergedWords = [...baseWords, ...words.filter(w => !baseWords.includes(w))];
  const cardWidth = Math.max(settings ? cardDimensionsForSize(settings.cardSize).width : 320, 340);
  const canSend = !busy && !!text.trim();
  return <View onLayout={e => onHeight(e.nativeEvent.layout.height)} {...webDataProps({ threadmapCard: INLINE_DRAG_ID })} style={{ position: "absolute", left: position.x, top: position.y, width: cardWidth, borderStyle: "dashed", borderRadius: 14, borderWidth: 1.5, borderColor: c.accent, backgroundColor: c.surface1, padding: 12, gap: 10, ...webCardShadowStyle(false, c.border) }}>
    <View {...webDataProps({ threadmapDragHandle: INLINE_DRAG_ID })} style={{ height: 12, alignItems: "center", justifyContent: "center", marginTop: -4, ...webDragHandleStyle() }}>
      <Text style={{ color: c.foregroundMuted, fontSize: 12, lineHeight: 12 }}>···</Text>
    </View>
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.accent }} />
        <Text style={{ color: c.foreground, fontSize: 13, fontWeight: "700" }}>{t("continueFollowUpTitle")}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={t("cancelFollowUpDraft")} disabled={busy} onPress={onClose} style={{ width: 24, height: 24, borderRadius: 6, alignItems: "center", justifyContent: "center", opacity: busy ? 0.4 : 1 }}>
        <Text style={{ color: c.foregroundMuted, fontSize: 13 }}>✕</Text>
      </Pressable>
    </View>
    <TextInput ref={input} autoFocus multiline value={text} editable={!busy} onChangeText={value => drafts.setFollowUpDraft(card.agentId, value)} placeholder={t("followUpPromptPlaceholder")} placeholderTextColor={c.foregroundMuted} style={{ color: c.foreground, backgroundColor: c.surface0, borderColor: c.border, borderWidth: 1, borderRadius: 10, fontSize: 13, lineHeight: 19, minHeight: 80, maxHeight: 260, padding: 10, ...webVerticalResizeStyle() }} />
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 5 }}>
      {mergedWords.map(word => (
        <View key={word} style={{ flexDirection: "row", alignItems: "center", borderRadius: 999, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface0 }}>
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => drafts.setFollowUpDraft(card.agentId, appendQuickWord(drafts.getFollowUpDraft(card.agentId), word))} style={{ paddingHorizontal: 8, paddingVertical: 3 }}>
            <Text style={{ color: c.foregroundMuted, fontSize: 11.5 }}>{word}</Text>
          </Pressable>
          {words.includes(word) && (
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => drafts.removeQuickWord(word)} style={{ paddingRight: 6, paddingVertical: 3 }}>
              <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>×</Text>
            </Pressable>
          )}
        </View>
      ))}
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => setAdding(!adding)} style={{ borderRadius: 999, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface0, paddingHorizontal: 8, paddingVertical: 3 }}>
        <Text style={{ color: c.foregroundMuted, fontSize: 11.5 }}>{t("addQuickWord")}</Text>
      </Pressable>
    </View>
    {adding && (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <TextInput value={newWord} onChangeText={setNewWord} placeholder={t("newQuickWordPlaceholder")} placeholderTextColor={c.foregroundMuted} style={{ flex: 1, color: c.foreground, backgroundColor: c.surface0, borderColor: c.border, borderWidth: 1, borderRadius: 8, fontSize: 12, paddingHorizontal: 8, paddingVertical: 5 }} />
        {linkAction(t("add"), () => { drafts.addQuickWord(newWord); setNewWord(""); setAdding(false); }, !newWord.trim() || busy)}
        {linkAction(t("cancel"), () => { setNewWord(""); setAdding(false); })}
      </View>
    )}
    {!!message && <View style={{ gap: 4, backgroundColor: c.surface0, borderRadius: 8, padding: 8 }}><Text style={{ color: c.statusWarning, fontSize: 12 }}>{message}</Text>{navigation && linkAction(t("viewInNative"), () => navigation.openAgent({ agentId: card.agentId }))}</View>}
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 2 }}>
      <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>{t("shortcutSendHint")}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={t("sendFollowUp")} disabled={!canSend} onPress={() => { void submit(); }} style={{ paddingHorizontal: 14, paddingVertical: 6, borderRadius: 8, backgroundColor: canSend ? c.accent : c.surface0, borderWidth: canSend ? 0 : 1, borderColor: c.border, opacity: busy ? 0.55 : 1 }}>
        <Text style={{ color: canSend ? c.surface0 : c.foregroundMuted, fontSize: 12, fontWeight: "600" }}>{busy ? t("sending") : t("sendFollowUpBtn")}</Text>
      </Pressable>
    </View>
  </View>;
}
