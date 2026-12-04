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
  const choices = (values: { id: string; label: string }[], selected: string, choose: (id: string) => void) => <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>{values.map(v => <Pressable key={v.id} accessibilityRole="button" disabled={locked} onPress={() => choose(v.id)} style={{ borderWidth: 1, borderRadius: 12, padding: 5, borderColor: v.id === selected ? c.accent : c.border }}><Text style={{ color: v.id === selected ? c.accent : c.foreground }}>{v.label}</Text></Pressable>)}</View>;
  const action = (label: string, onPress: () => void, disabled = false) => <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={{ padding: 4 }}><Text style={{ color: disabled ? c.foregroundMuted : c.accent }}>{label}</Text></Pressable>;
  const shown = draft.result;
  const baseWords = settings?.quickWords ?? [...DEFAULT_QUICK_WORDS];
  const mergedWords = [...baseWords, ...words.filter(w => !baseWords.includes(w))];
  const cardWidth = settings ? cardDimensionsForSize(settings.cardSize).width : 320;
  return <View onLayout={e => onHeight(e.nativeEvent.layout.height)} {...webDataProps({ threadmapCard: INLINE_DRAG_ID })} style={{ position: "absolute", left: position.x, top: position.y, width: cardWidth, borderStyle: "dashed", borderRadius: 12, borderWidth: 1.5, borderColor: c.accent, backgroundColor: c.surface1, padding: 10, gap: 8, ...webCardShadowStyle(false, c.border) }}>
    <View {...webDataProps({ threadmapDragHandle: INLINE_DRAG_ID })} style={{ alignItems: "center", ...webDragHandleStyle() }}><Text style={{ color: c.foregroundMuted }}>···</Text></View>
    <Text style={{ color: c.foreground, fontWeight: "600" }}><Text style={{ color: c.accent }}>●</Text> 新的分支</Text>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>{mergedWords.map(word => <View key={word} style={{ flexDirection: "row", alignItems: "center", borderRadius: 12, borderWidth: 1, borderColor: c.border }}>{action(word, () => update({ prompt: appendQuickWord(draft.prompt, word) }), locked)}{words.includes(word) && action("×", () => drafts.removeQuickWord(word), locked)}</View>)}{action("+", () => setAdding(!adding), locked)}</View>
    {adding && <View style={{ flexDirection: "row", gap: 4 }}><TextInput value={newWord} onChangeText={setNewWord} placeholder="添加常用词" placeholderTextColor={c.foregroundMuted} style={{ flex: 1, color: c.foreground, borderColor: c.border, borderWidth: 1, padding: 4 }} />{action("添加", () => { drafts.addQuickWord(newWord); setNewWord(""); setAdding(false); }, !newWord.trim())}{action("取消", () => { setNewWord(""); setAdding(false); })}</View>}
    {action(`${models.find(m => m.id === draft.model)?.label || draft.model || "选择模型"} · ${draft.scope === "full_until_turn" ? "完整历史" : `最近 ${draft.recentTurnCount} 轮`} ${expanded ? "▴" : "▾"}`, () => setExpanded(!expanded))}
    {expanded && <View style={{ gap: 6 }}><Text style={{ color: c.foregroundMuted }}>Provider</Text>{choices(providers.map(id => ({ id, label: id })), draft.provider, provider => update({ provider, model: "", modeId: "", thinkingOptionId: "" }))}<Text style={{ color: c.foregroundMuted }}>模型 · {verifiedCombination(draft.provider, draft.model) ? "已验证" : "未验证组合"}</Text><ScrollView nestedScrollEnabled {...webDataProps({ threadmapScroll: "true" })} style={{ maxHeight: 136 }}>{choices(models.map(m => ({ id: m.id, label: m.label || m.id })), draft.model, model => update({ model, thinkingOptionId: "" }))}</ScrollView>{!!modes.length && <><Text style={{ color: c.foregroundMuted }}>模式</Text>{choices([{ id: "", label: "默认" }, ...modes.map(m => ({ id: m.id, label: m.label }))], draft.modeId, modeId => update({ modeId }))}</>}{!!models.find(m => m.id === draft.model)?.thinkingOptions?.length && <><Text style={{ color: c.foregroundMuted }}>思考选项</Text>{choices([{ id: "", label: "默认" }, ...models.find(m => m.id === draft.model)!.thinkingOptions!.map(x => ({ id: x.id, label: x.label }))], draft.thinkingOptionId, thinkingOptionId => update({ thinkingOptionId }))}</>}<Text style={{ color: c.foregroundMuted }}>交接范围</Text>{choices([{ id: "full_until_turn", label: "完整历史" }, { id: "recent_k_turns", label: "最近 K 轮" }], draft.scope, scope => update({ scope: scope as BranchDraft["scope"] }))}{draft.scope === "recent_k_turns" && <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><Text style={{ color: c.foreground }}>最近</Text><TextInput accessibilityLabel="最近轮数" keyboardType="number-pad" editable={!locked} value={recentText} onChangeText={value => { if (!/^\d*$/.test(value)) return; setRecentText(value); const count = parseRecentTurnCount(value); if (count !== null) update({ recentTurnCount: count }); }} onBlur={() => setRecentText(String(drafts.getBranchOptions(card.cardId).recentTurnCount))} style={{ width: 64, color: c.foreground, borderColor: c.border, borderWidth: 1, borderRadius: 6, padding: 4 }} /><Text style={{ color: c.foreground }}>轮</Text></View>}</View>}
    <TextInput ref={input} multiline value={draft.prompt} editable={!locked} onChangeText={prompt => update({ prompt })} placeholder="输入这个分支的新问题" placeholderTextColor={c.foregroundMuted} style={{ color: c.foreground, borderColor: c.border, borderWidth: 1, minHeight: 76, maxHeight: 360, padding: 8, ...webVerticalResizeStyle() }} />
    {preview && <View style={{ gap: 4 }}>{!!preview.sharedCwdWarning && <Text style={{ color: c.statusWarning }}>{preview.sharedCwdWarning}</Text>}{!!preview.blockedReason && <Text style={{ color: preview.budget.exceedsLimit ? c.statusWarning : c.statusDanger }}>{preview.blockedReason}</Text>}{preview.targetSupportStatus === "unavailable" && <Text style={{ color: c.statusDanger }}>目标模型不可用</Text>}{preview.budget.exceedsLimit && <><Pressable accessibilityRole="checkbox" accessibilityState={{ checked: draft.confirmed }} onPress={() => { const current = drafts.getBranchOptions(card.cardId); if (!current.operationId && !drafts.isSending(`branch:${card.cardId}`)) drafts.setBranchOptions(card.cardId, { ...current, confirmed: !current.confirmed }); }}><Text style={{ color: c.statusWarning }}>{draft.confirmed ? "☑" : "☐"} 超出预算，确认继续发送</Text></Pressable>{action("改用最近 5 轮", () => update({ scope: "recent_k_turns", recentTurnCount: 5 }))}</>}</View>}
    {!!message && <Text style={{ color: c.statusDanger }}>{message}</Text>}
    {shown && <View style={{ gap: 4 }}><Text style={{ color: c.statusWarning }}>阶段：{shown.phase}</Text>{!!shown.errorMessage && <Text style={{ color: c.statusWarning }}>{shown.errorMessage}</Text>}{action("去原生会话核对", () => navigation?.openAgent({ agentId: shown.newAgentId ?? card.agentId }), !navigation)}{!shown.newAgentId && <Text style={{ color: c.statusWarning }}>新会话 ID 未知，请在原生界面核对创建状态，不会自动重发。</Text>}{recoveryActions(shown).map(a => <View key={a}>{action(a === "register_lineage" ? "补登记血缘" : "重试发送首条任务", () => { void recover(a); }, busy)}</View>)}</View>}
    <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}><Pressable accessibilityRole="button" accessibilityLabel="取消分支草稿" disabled={busy} onPress={onClose} style={{ width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center" }}><Text style={{ color: c.foreground }}>✕</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel="发送分支" disabled={locked || !draft.prompt.trim() || !draft.provider || !draft.model} onPress={() => { void submit(); }} style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: c.accent, alignItems: "center", justifyContent: "center", opacity: locked ? 0.5 : 1 }}><Text style={{ color: c.surface0 }}>↑</Text></Pressable></View>
  </View>;
}

function InlineFollowUpCard({ workspaceId, card, position, drafts, settings, theme, navigation, onClose, onChanged, onHeight }: Props) {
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
    else if (result === "rejected_running") setMessage("当前会话正在运行中，请稍候或去原生会话查看");
    else if (result === "ambiguous") setMessage("发送状态不明确，请去原生会话核对，不会自动重发。");
  }
  submitRef.current = () => { void submit(); };
  const action = (label: string, onPress: () => void, disabled = false) => <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={{ padding: 4 }}><Text style={{ color: disabled ? c.foregroundMuted : c.accent }}>{label}</Text></Pressable>;
  const baseWords = settings?.quickWords ?? [...DEFAULT_QUICK_WORDS];
  const mergedWords = [...baseWords, ...words.filter(w => !baseWords.includes(w))];
  const cardWidth = settings ? cardDimensionsForSize(settings.cardSize).width : 320;
  return <View onLayout={e => onHeight(e.nativeEvent.layout.height)} {...webDataProps({ threadmapCard: INLINE_DRAG_ID })} style={{ position: "absolute", left: position.x, top: position.y, width: cardWidth, borderStyle: "dashed", borderRadius: 12, borderWidth: 1.5, borderColor: c.accent, backgroundColor: c.surface1, padding: 10, gap: 8, ...webCardShadowStyle(false, c.border) }}>
    <View {...webDataProps({ threadmapDragHandle: INLINE_DRAG_ID })} style={{ alignItems: "center", ...webDragHandleStyle() }}><Text style={{ color: c.foregroundMuted }}>···</Text></View>
    <Text style={{ color: c.foreground, fontWeight: "600" }}><Text style={{ color: c.accent }}>●</Text> 继续追问</Text>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>{mergedWords.map(word => <View key={word} style={{ flexDirection: "row", alignItems: "center", borderRadius: 12, borderWidth: 1, borderColor: c.border }}>{action(word, () => drafts.setFollowUpDraft(card.agentId, appendQuickWord(drafts.getFollowUpDraft(card.agentId), word)), busy)}{words.includes(word) && action("×", () => drafts.removeQuickWord(word), busy)}</View>)}{action("+", () => setAdding(!adding), busy)}</View>
    {adding && <View style={{ flexDirection: "row", gap: 4 }}><TextInput value={newWord} onChangeText={setNewWord} placeholder="添加常用词" placeholderTextColor={c.foregroundMuted} style={{ flex: 1, color: c.foreground, borderColor: c.border, borderWidth: 1, padding: 4 }} />{action("添加", () => { drafts.addQuickWord(newWord); setNewWord(""); setAdding(false); }, !newWord.trim() || busy)}{action("取消", () => { setNewWord(""); setAdding(false); })}</View>}
    <TextInput ref={input} autoFocus multiline value={text} editable={!busy} onChangeText={value => drafts.setFollowUpDraft(card.agentId, value)} placeholder="输入下一轮追问" placeholderTextColor={c.foregroundMuted} style={{ color: c.foreground, borderColor: c.border, borderWidth: 1, minHeight: 76, maxHeight: 360, padding: 8, ...webVerticalResizeStyle() }} />
    {!!message && <View><Text style={{ color: c.statusWarning }}>{message}</Text>{navigation && action("去原生会话查看", () => navigation.openAgent({ agentId: card.agentId }))}</View>}
    <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}><Pressable accessibilityRole="button" accessibilityLabel="取消追问草稿" disabled={busy} onPress={onClose} style={{ width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center" }}><Text style={{ color: c.foreground }}>✕</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel="发送追问" disabled={busy || !text.trim()} onPress={() => { void submit(); }} style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: c.accent, alignItems: "center", justifyContent: "center", opacity: busy ? 0.5 : 1 }}><Text style={{ color: c.surface0 }}>↑</Text></Pressable></View>
  </View>;
}
